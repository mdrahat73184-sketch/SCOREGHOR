import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AuctionBidDoc,
  AuctionStateDoc,
  PlayerRecord,
  StaffRoleType,
  TeamRecord,
  TransferHistoryEntry,
} from '../types/npl';
import { recordActivityLog } from './activityLog';

export async function initializeAuctionIfNeeded(seasonId: string): Promise<void> {
  const ref = doc(db, 'auctions', seasonId);
  const path = `auctions/${seasonId}`;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          seasonId,
          status: 'idle',
          currentBid: 0,
          roundNumber: 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function putPlayerOnBlock(input: {
  seasonId: string;
  player: PlayerRecord;
  timerSeconds?: number;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<void> {
  const timerMs = (input.timerSeconds ?? 25) * 1000;
  const auctionRef = doc(db, 'auctions', input.seasonId);
  const playerRef = doc(db, 'players', input.player.id);
  const path = `auctions/${input.seasonId}`;

  try {
    await runTransaction(db, async (tx) => {
      const auctionSnap = await tx.get(auctionRef);
      const nextRound = auctionSnap.exists()
        ? ((auctionSnap.data().roundNumber as number) || 1)
        : 1;

      tx.set(
        auctionRef,
        {
          seasonId: input.seasonId,
          status: 'live',
          currentPlayerId: input.player.id,
          currentCategory: input.player.category,
          currentBid: input.player.basePrice,
          highestBidderTeamId: '',
          highestBidderTeamName: '',
          timerEndsAtMs: Date.now() + timerMs,
          roundNumber: nextRound,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      tx.update(playerRef, {
        auctionStatus: 'on_block',
        updatedAt: serverTimestamp(),
      });
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'AUCTION_ON_BLOCK',
      entityType: 'player',
      entityId: input.player.id,
      summary: `${input.player.name} (${input.player.category}) কে নিলামে তোলা হয়েছে`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function placeAuctionBid(input: {
  seasonId: string;
  teamId: string;
  bidAmount: number;
  maxSquadSize: number;
  bidderEmail: string;
  extendSeconds?: number;
}): Promise<void> {
  const auctionRef = doc(db, 'auctions', input.seasonId);
  const teamRef = doc(db, 'teams', input.teamId);
  const bidColRef = collection(db, 'auctions', input.seasonId, 'bids');
  const bidDocRef = doc(bidColRef);
  const path = `auctions/${input.seasonId}`;

  try {
    await runTransaction(db, async (tx) => {
      const [auctionSnap, teamSnap] = await Promise.all([
        tx.get(auctionRef),
        tx.get(teamRef),
      ]);

      if (!auctionSnap.exists()) throw new Error('নিলাম এখনো শুরু হয়নি।');
      if (!teamSnap.exists()) throw new Error('দল পাওয়া যায়নি।');

      const auction = auctionSnap.data() as AuctionStateDoc;
      const team = teamSnap.data() as TeamRecord;

      if (auction.status !== 'live' || !auction.currentPlayerId) {
        throw new Error('নিলাম বর্তমানে লাইভ নয়।');
      }
      if ((team.squadCount || 0) >= input.maxSquadSize) {
        throw new Error(`${team.name}-এর স্কোয়াড সীমা (${input.maxSquadSize}) পূর্ণ হয়েছে।`);
      }
      if ((team.budgetRemaining || 0) < input.bidAmount) {
        throw new Error(`${team.name}-এর অবশিষ্ট বাজেট (${team.budgetRemaining}) পর্যাপ্ত নয়।`);
      }

      const hasExistingBidder = Boolean(auction.highestBidderTeamId);
      if (hasExistingBidder) {
        if (input.bidAmount <= auction.currentBid) {
          throw new Error('বর্তমান বিডের চেয়ে বেশি মূল্য দিতে হবে।');
        }
        if (auction.highestBidderTeamId === input.teamId) {
          throw new Error('আপনার দল ইতোমধ্যে সর্বোচ্চ বিডার।');
        }
      } else if (input.bidAmount < auction.currentBid) {
        throw new Error('বিড Base Price-এর কম হতে পারবে না।');
      }

      const nextTimer = Date.now() + (input.extendSeconds ?? 20) * 1000;

      tx.update(auctionRef, {
        currentBid: Math.round(input.bidAmount),
        highestBidderTeamId: input.teamId,
        highestBidderTeamName: team.name.slice(0, 64),
        timerEndsAtMs: nextTimer,
        updatedAt: serverTimestamp(),
      });

      tx.set(bidDocRef, {
        playerId: auction.currentPlayerId,
        teamId: input.teamId,
        teamName: team.name.slice(0, 64),
        amount: Math.round(input.bidAmount),
        bidderEmail: input.bidderEmail.trim().toLowerCase(),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAuctionClockOrStatus(input: {
  seasonId: string;
  status?: 'live' | 'paused' | 'idle';
  extendSeconds?: number;
}): Promise<void> {
  const auctionRef = doc(db, 'auctions', input.seasonId);
  const path = `auctions/${input.seasonId}`;
  try {
    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (input.status) patch.status = input.status;
    if (input.extendSeconds) patch.timerEndsAtMs = Date.now() + input.extendSeconds * 1000;
    await updateDoc(auctionRef, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveCurrentAuctionPlayer(input: {
  seasonId: string;
  outcome: 'sold' | 'unsold';
  maxSquadSize: number;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  const auctionRef = doc(db, 'auctions', input.seasonId);
  const path = `auctions/${input.seasonId}`;

  try {
    let summary = '';

    await runTransaction(db, async (tx) => {
      const auctionSnap = await tx.get(auctionRef);
      if (!auctionSnap.exists()) throw new Error('নিলাম স্টেট পাওয়া যায়নি।');
      const auction = auctionSnap.data() as AuctionStateDoc;
      if (!auction.currentPlayerId) throw new Error('মঞ্চে কোনো খেলোয়াড় নেই।');

      const playerRef = doc(db, 'players', auction.currentPlayerId);
      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists()) throw new Error('খেলোয়াড় পাওয়া যায়নি।');
      const player = playerSnap.data() as PlayerRecord;

      if (input.outcome === 'sold') {
        if (!auction.highestBidderTeamId) {
          throw new Error('কোনো দল বিড করেনি। তাই SOLD করা যাবে না — UNSOLD ব্যবহার করুন।');
        }
        const teamRef = doc(db, 'teams', auction.highestBidderTeamId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists()) throw new Error('বিজয়ী দল পাওয়া যায়নি।');
        const team = teamSnap.data() as TeamRecord;

        if ((team.squadCount || 0) >= input.maxSquadSize) {
          throw new Error(`${team.name}-এর স্কোয়াড পূর্ণ হয়ে গেছে।`);
        }
        if ((team.budgetRemaining || 0) < auction.currentBid) {
          throw new Error(`${team.name}-এর বাজেট পর্যাপ্ত নয়।`);
        }

        const newSpent = (team.budgetSpent || 0) + auction.currentBid;
        tx.update(teamRef, {
          budgetSpent: newSpent,
          budgetRemaining: Math.max(0, (team.budgetTotal || 0) - newSpent),
          squadCount: (team.squadCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });

        const historyItem: TransferHistoryEntry = {
          fromTeamId: 'auction',
          toTeamId: auction.highestBidderTeamId,
          fromTeamName: 'CrownPitch Auction',
          toTeamName: team.name,
          type: 'auction',
          price: auction.currentBid,
          dateIso: new Date().toISOString().slice(0, 10),
        };
        const nextHistory = [...(player.transferHistory || []), historyItem].slice(-20);

        tx.update(playerRef, {
          teamId: auction.highestBidderTeamId,
          soldPrice: auction.currentBid,
          auctionStatus: 'sold',
          transferHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        tx.update(auctionRef, {
          status: 'sold',
          lastResolution: {
            outcome: 'sold',
            playerId: auction.currentPlayerId,
            playerName: player.name,
            teamId: auction.highestBidderTeamId,
            teamName: team.name,
            price: auction.currentBid,
            previousStatus: 'pending',
          },
          updatedAt: serverTimestamp(),
        });

        summary = `${player.name} কে ${team.name} দলে ${auction.currentBid} পয়েন্টে SOLD করা হয়েছে`;
      } else {
        tx.update(playerRef, {
          auctionStatus: 'unsold',
          updatedAt: serverTimestamp(),
        });

        tx.update(auctionRef, {
          status: 'unsold',
          lastResolution: {
            outcome: 'unsold',
            playerId: auction.currentPlayerId,
            playerName: player.name,
            teamId: '',
            teamName: '',
            price: 0,
            previousStatus: 'pending',
          },
          updatedAt: serverTimestamp(),
        });

        summary = `${player.name} কে UNSOLD ঘোষণা করা হয়েছে`;
      }
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.outcome === 'sold' ? 'AUCTION_SOLD' : 'AUCTION_UNSOLD',
      entityType: 'auction',
      entityId: input.seasonId,
      summary,
    });

    return summary;
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function undoLastAuctionStep(input: {
  seasonId: string;
  actorEmail: string;
  actorName: string;
  actorRole: StaffRoleType;
}): Promise<string> {
  const auctionRef = doc(db, 'auctions', input.seasonId);
  const path = `auctions/${input.seasonId}`;

  try {
    let summary = '';
    const bidsSnap = await getDocs(
      query(collection(db, 'auctions', input.seasonId, 'bids'), orderBy('createdAt', 'desc'), limit(20))
    );
    const bids = bidsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuctionBidDoc, 'id'>) }));

    await runTransaction(db, async (tx) => {
      const auctionSnap = await tx.get(auctionRef);
      if (!auctionSnap.exists()) throw new Error('নিলাম স্টেট পাওয়া যায়নি।');
      const auction = auctionSnap.data() as AuctionStateDoc;

      if ((auction.status === 'sold' || auction.status === 'unsold') && auction.lastResolution) {
        const res = auction.lastResolution;
        const targetPlayerId = res.playerId || auction.currentPlayerId;
        if (!targetPlayerId) throw new Error('খেলোয়াড়ের তথ্য পাওয়া যায়নি।');
        const playerRef = doc(db, 'players', targetPlayerId);
        const playerSnap = await tx.get(playerRef);
        if (!playerSnap.exists()) throw new Error('খেলোয়াড় পাওয়া যায়নি।');
        const player = playerSnap.data() as PlayerRecord;

        if (res.outcome === 'sold' && res.teamId) {
          const teamRef = doc(db, 'teams', res.teamId);
          const teamSnap = await tx.get(teamRef);
          if (teamSnap.exists()) {
            const team = teamSnap.data() as TeamRecord;
            const newSpent = Math.max(0, (team.budgetSpent || 0) - (res.price ?? 0));
            tx.update(teamRef, {
              budgetSpent: newSpent,
              budgetRemaining: Math.max(0, (team.budgetTotal || 0) - newSpent),
              squadCount: Math.max(0, (team.squadCount || 0) - 1),
              updatedAt: serverTimestamp(),
            });
          }
          const trimmedHistory = (player.transferHistory || []).slice(0, -1);
          tx.update(playerRef, {
            teamId: '',
            soldPrice: 0,
            auctionStatus: 'on_block',
            transferHistory: trimmedHistory,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(playerRef, {
            auctionStatus: 'on_block',
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(auctionRef, {
          status: 'paused',
          currentPlayerId: targetPlayerId,
          updatedAt: serverTimestamp(),
        });

        summary = `${res.playerName}-এর ${res.outcome.toUpperCase()} সিদ্ধান্ত Undo করা হয়েছে`;
        return;
      }

      if (auction.currentPlayerId && auction.highestBidderTeamId) {
        const playerSnap = await tx.get(doc(db, 'players', auction.currentPlayerId));
        const basePrice = playerSnap.exists() ? (playerSnap.data().basePrice as number) : 0;
        const playerBids = bids.filter((b) => b.playerId === auction.currentPlayerId);
        const prevBid = playerBids[1];

        if (playerBids[0]) {
          tx.delete(doc(db, 'auctions', input.seasonId, 'bids', playerBids[0].id));
        }

        tx.update(auctionRef, {
          currentBid: prevBid ? prevBid.amount : basePrice,
          highestBidderTeamId: prevBid ? prevBid.teamId : '',
          highestBidderTeamName: prevBid ? prevBid.teamName : '',
          updatedAt: serverTimestamp(),
        });

        summary = 'সর্বশেষ বিড Undo করা হয়েছে';
        return;
      }

      throw new Error('Undo করার মতো কোনো অ্যাকশন নেই।');
    });

    await recordActivityLog({
      actorEmail: input.actorEmail,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: 'AUCTION_UNDO',
      entityType: 'auction',
      entityId: input.seasonId,
      summary,
    });

    return summary;
  } catch (error) {
    if (error instanceof Error && !error.message.startsWith('{') && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetAuctionToIdle(seasonId: string): Promise<void> {
  const auctionRef = doc(db, 'auctions', seasonId);
  await setDoc(
    auctionRef,
    {
      seasonId,
      status: 'idle',
      currentPlayerId: '',
      currentCategory: '',
      currentBid: 0,
      highestBidderTeamId: '',
      highestBidderTeamName: '',
      roundNumber: 1,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
