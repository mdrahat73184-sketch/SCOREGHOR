import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { QuickMatchRecord } from '../types/npl';

const LOCAL_STORAGE_KEY = 'scoreghor_quick_matches_v1';

export function readLocalQuickMatches(): QuickMatchRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuickMatchRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeLocalQuickMatches(matches: QuickMatchRecord[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(matches.slice(0, 40)));
  } catch {
    // ignore quota issues
  }
}

export async function saveQuickMatch(match: QuickMatchRecord): Promise<QuickMatchRecord> {
  const updated: QuickMatchRecord = {
    ...match,
    updatedAtMs: Date.now(),
  };

  const existing = readLocalQuickMatches();
  const nextLocal = [updated, ...existing.filter((m) => m.id !== updated.id)];
  writeLocalQuickMatches(nextLocal);

  const user = auth.currentUser;
  if (user && user.emailVerified && (!updated.ownerUid || updated.ownerUid === user.uid)) {
    const cloudPayload: QuickMatchRecord = {
      ...updated,
      ownerUid: updated.ownerUid || user.uid,
    };
    try {
      await setDoc(doc(db, 'quickMatches', cloudPayload.id), cloudPayload);
    } catch {
      // keep local copy if offline or unowned
    }
    return cloudPayload;
  }

  return updated;
}

export async function deleteQuickMatch(matchId: string): Promise<void> {
  const nextLocal = readLocalQuickMatches().filter((m) => m.id !== matchId);
  writeLocalQuickMatches(nextLocal);

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    try {
      await deleteDoc(doc(db, 'quickMatches', matchId));
    } catch {
      // ignore if local-only
    }
  }
}

export function subscribePublicQuickMatches(
  onUpdate: (matches: QuickMatchRecord[]) => void
): () => void {
  const mergeAndEmit = (cloudMatches: QuickMatchRecord[]) => {
    const localMatches = readLocalQuickMatches();
    const map = new Map<string, QuickMatchRecord>();
    for (const m of localMatches) map.set(m.id, m);
    for (const m of cloudMatches) {
      const existing = map.get(m.id);
      if (!existing || m.updatedAtMs >= existing.updatedAtMs) {
        map.set(m.id, m);
      }
    }
    const merged = Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    onUpdate(merged);
  };

  mergeAndEmit([]);

  const q = query(collection(db, 'quickMatches'), orderBy('updatedAtMs', 'desc'), limit(20));
  const unsub = onSnapshot(
    q,
    (snap) => {
      const cloudMatches = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<QuickMatchRecord, 'id'>),
      }));
      mergeAndEmit(cloudMatches);
    },
    () => {
      mergeAndEmit([]);
    }
  );

  return unsub;
}
