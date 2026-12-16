import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { Award, Check, Copy, Download, FileSpreadsheet, Share2, Trophy, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { db } from '../lib/firebase';
import { fetchPhotoDataUrl } from '../services/photoService';
import {
  BallEventRecord,
  MatchRecord,
  PlayerRecord,
  SeasonConfig,
  TeamRecord,
} from '../types/npl';
import { computeInningsFromBalls } from '../utils/cricketStats';

interface ShareResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  match: MatchRecord;
  season: SeasonConfig | null;
  teamA?: TeamRecord;
  teamB?: TeamRecord;
  players: PlayerRecord[];
  balls?: BallEventRecord[];
  initialReportType?: 'summary' | 'scoresheet';
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

export const ShareResultModal: React.FC<ShareResultModalProps> = ({
  isOpen,
  onClose,
  match,
  season,
  teamA,
  teamB,
  players,
  balls,
  initialReportType = 'summary',
}) => {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [reportType, setReportType] = useState<'summary' | 'scoresheet'>(initialReportType);
  const [fetchedBalls, setFetchedBalls] = useState<BallEventRecord[]>([]);
  const [loadingBalls, setLoadingBalls] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReportType(initialReportType);
    }
  }, [isOpen, initialReportType, match.id]);

  // Fetch balls if caller didn't supply them (e.g. from Fixtures or Recent Cards)
  useEffect(() => {
    if (!isOpen || balls !== undefined) return;
    let cancelled = false;
    setLoadingBalls(true);
    void getDocs(query(collection(db, 'matches', match.id, 'balls'), orderBy('createdAt', 'asc')))
      .then((snap) => {
        if (!cancelled) {
          setFetchedBalls(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<BallEventRecord, 'id'>),
            }))
          );
        }
      })
      .catch(() => {
        if (!cancelled) setFetchedBalls([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingBalls(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, match.id, balls]);

  const effectiveBalls = balls ?? fetchedBalls;
  const playersById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamsById = useMemo(() => {
    const map = new Map<string, TeamRecord>();
    if (teamA) map.set(teamA.id, teamA);
    if (teamB) map.set(teamB.id, teamB);
    return map;
  }, [teamA, teamB]);

  const inn1 = match.innings1Summary;
  const inn2 = match.innings2Summary;
  const inn1Team = inn1?.battingTeamId === teamA?.id ? teamA : teamB;
  const inn2Team = inn2?.battingTeamId === teamA?.id ? teamA : teamB;
  const motm = players.find((p) => p.id === match.manOfTheMatchPlayerId);
  const winnerTeam =
    match.winnerTeamId === teamA?.id
      ? teamA
      : match.winnerTeamId === teamB?.id
        ? teamB
        : undefined;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const renderSummaryCard = async () => {
      const [coverDataUrl, logoDataUrl] = await Promise.all([
        winnerTeam?.coverPhotoId ? fetchPhotoDataUrl(winnerTeam.coverPhotoId) : Promise.resolve(null),
        winnerTeam?.logoPhotoId ? fetchPhotoDataUrl(winnerTeam.logoPhotoId) : Promise.resolve(null),
      ]);
      if (cancelled || !canvasRef.current) return;

      const [coverImg, logoImg] = await Promise.all([
        coverDataUrl ? loadImage(coverDataUrl) : Promise.resolve(null),
        logoDataUrl ? loadImage(logoDataUrl) : Promise.resolve(null),
      ]);
      if (cancelled || !canvasRef.current) return;

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = 960;
      const H = 560;
      canvas.width = W;
      canvas.height = H;

      const baseGrad = ctx.createLinearGradient(0, 0, W, H);
      baseGrad.addColorStop(0, '#070F1E');
      baseGrad.addColorStop(1, '#0F223D');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, W, H);

      if (coverImg) {
        const scale = Math.max(W / coverImg.width, H / coverImg.height);
        const dw = coverImg.width * scale;
        const dh = coverImg.height * scale;
        const dx = (W - dw) / 2;
        const dy = (H - dh) / 2;
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.drawImage(coverImg, dx, dy, dw, dh);
        ctx.restore();

        const scrim = ctx.createLinearGradient(0, 0, 0, H);
        scrim.addColorStop(0, 'rgba(7, 15, 30, 0.78)');
        scrim.addColorStop(0.5, 'rgba(7, 15, 30, 0.65)');
        scrim.addColorStop(1, 'rgba(7, 15, 30, 0.94)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);
      } else if (winnerTeam) {
        const teamWash = ctx.createRadialGradient(W * 0.78, H * 0.25, 20, W * 0.78, H * 0.25, 420);
        teamWash.addColorStop(0, `${winnerTeam.primaryColor}45`);
        teamWash.addColorStop(1, 'rgba(7, 15, 30, 0)');
        ctx.fillStyle = teamWash;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.strokeStyle = winnerTeam ? '#F59E0B' : '#14B8A6';
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, W - 36, H - 36);

      ctx.fillStyle = '#14B8A6';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(`SCOREGHOR · ${season?.name || 'TOURNAMENT'}`, 48, 66);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '16px sans-serif';
      ctx.fillText(
        `MATCH #${match.matchNumber} · ${match.stage.toUpperCase()} · ${match.venue || season?.location || 'ScoreGhor Ground'}`,
        48,
        96
      );

      if (winnerTeam) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fillRect(48, 118, W - 96, 94);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(48, 118, W - 96, 94);

        if (logoImg) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(66, 131, 68, 68, 14);
          ctx.clip();
          ctx.drawImage(logoImg, 66, 131, 68, 68);
          ctx.restore();
        } else {
          ctx.fillStyle = winnerTeam.primaryColor || '#14B8A6';
          ctx.fillRect(66, 131, 68, 68);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 24px sans-serif';
          ctx.fillText(winnerTeam.shortName.slice(0, 4), 76, 173);
        }

        ctx.fillStyle = '#FCD34D';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText('MATCH WINNER PHOTOCARD', 152, 152);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText(winnerTeam.name, 152, 192);
      }

      const row1Y = winnerTeam ? 236 : 150;
      const row2Y = winnerTeam ? 334 : 262;

      ctx.fillStyle = 'rgba(13, 27, 46, 0.88)';
      ctx.fillRect(48, row1Y, W - 96, 82);
      ctx.fillStyle = inn1Team?.primaryColor || '#14B8A6';
      ctx.fillRect(48, row1Y, 10, 82);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(inn1Team?.name || teamA?.name || 'Team 1', 78, row1Y + 50);
      ctx.fillStyle = '#FCD34D';
      ctx.font = 'bold 30px monospace';
      const s1 = inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.oversText})` : '0/0 (0.0)';
      ctx.fillText(s1, 610, row1Y + 52);

      ctx.fillStyle = 'rgba(13, 27, 46, 0.88)';
      ctx.fillRect(48, row2Y, W - 96, 82);
      ctx.fillStyle = inn2Team?.primaryColor || '#D4AF37';
      ctx.fillRect(48, row2Y, 10, 82);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(inn2Team?.name || teamB?.name || 'Team 2', 78, row2Y + 50);
      ctx.fillStyle = '#5EEAD4';
      ctx.font = 'bold 30px monospace';
      const s2 = inn2 ? `${inn2.runs}/${inn2.wickets} (${inn2.oversText})` : 'Yet to bat';
      ctx.fillText(s2, 610, row2Y + 52);

      ctx.fillStyle = '#F59E0B';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(match.resultText || 'LIVE MATCH UPDATE', 48, 466);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '18px sans-serif';
      const footerParts: string[] = [];
      if (motm) footerParts.push(`MOTM: ${motm.name}${motm.batch ? ` (${motm.batch})` : ''}`);
      if (match.activeScorerName) footerParts.push(`Scorer: ${match.activeScorerName}`);
      ctx.fillText(footerParts.join('   ·   ') || 'ScoreGhor Official Match Card', 48, 508);

      ctx.fillStyle = '#64748B';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('ScoreGhor · Dev: RI', W - 48, 508);
      ctx.textAlign = 'left';
    };

    const renderScoreSheet = () => {
      if (!canvasRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cInn1 = computeInningsFromBalls(match, 1, effectiveBalls, playersById);
      const cInn2 = computeInningsFromBalls(match, 2, effectiveBalls, playersById);

      const sections = [
        { num: 1 as const, computed: cInn1, summary: inn1 },
        { num: 2 as const, computed: cInn2, summary: inn2 },
      ].filter(
        (s) =>
          s.computed.battingCard.length > 0 ||
          s.computed.bowlingCard.length > 0 ||
          Boolean(s.summary)
      );

      const W = 1040;
      const PAD = 40;
      const ROW_H = 34;

      // Measure dynamic height
      let totalH = 220; // Top header + result/MOTM
      if (match.tossWinnerTeamId) totalH += 36;
      sections.forEach((sec) => {
        const batRows = Math.max(1, sec.computed.battingCard.length);
        const bowlRows = Math.max(1, sec.computed.bowlingCard.length);
        const hasFow = sec.computed.fallOfWickets.length > 0;
        totalH +=
          68 + // Innings banner
          36 + // Batting table head
          batRows * ROW_H +
          34 + // Extras bar
          (hasFow ? 34 : 0) +
          36 + // Bowling table head
          bowlRows * ROW_H +
          28; // Section bottom spacing
      });
      if (sections.length === 0) totalH += 120;
      totalH += 64; // Footer

      canvas.width = W;
      canvas.height = totalH;

      // Background
      const bg = ctx.createLinearGradient(0, 0, 0, totalH);
      bg.addColorStop(0, '#070F1E');
      bg.addColorStop(1, '#0B182E');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, totalH);

      // Outer border
      ctx.strokeStyle = '#14B8A6';
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, W - 28, totalH - 28);

      // Header Banner
      ctx.fillStyle = '#0D1E38';
      ctx.fillRect(PAD, 32, W - PAD * 2, 118);
      ctx.strokeStyle = 'rgba(20, 184, 166, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(PAD, 32, W - PAD * 2, 118);

      ctx.fillStyle = '#14B8A6';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(
        `SCOREGHOR OFFICIAL SCORE SHEET · ${season?.name || 'TOURNAMENT'}`,
        PAD + 20,
        66
      );

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(
        `Match #${match.matchNumber}: ${teamA?.name || 'Team A'} vs ${teamB?.name || 'Team B'}`,
        PAD + 20,
        102
      );

      ctx.fillStyle = '#94A3B8';
      ctx.font = '15px sans-serif';
      const metaParts = [
        match.stage.toUpperCase(),
        match.venue || season?.location || 'ScoreGhor Ground',
        `${match.oversLimit} Overs`,
      ];
      if (match.scheduledAt) metaParts.push(match.scheduledAt);
      if (match.activeScorerName) metaParts.push(`Scorer: ${match.activeScorerName}`);
      ctx.fillText(metaParts.join('  ·  '), PAD + 20, 130);

      let y = 166;

      // Toss line
      const tossTeam = match.tossWinnerTeamId ? teamsById.get(match.tossWinnerTeamId) : undefined;
      if (tossTeam && match.tossDecision) {
        ctx.fillStyle = 'rgba(20, 184, 166, 0.12)';
        ctx.fillRect(PAD, y, W - PAD * 2, 30);
        ctx.fillStyle = '#5EEAD4';
        ctx.font = '14px sans-serif';
        ctx.fillText(
          `Toss: ${tossTeam.name} won the toss & elected to ${match.tossDecision} first`,
          PAD + 14,
          y + 20
        );
        y += 38;
      }

      // Result / MOTM strip
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fillRect(PAD, y, W - PAD * 2, 42);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.strokeRect(PAD, y, W - PAD * 2, 42);
      ctx.fillStyle = '#FCD34D';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText(match.resultText || 'MATCH SUMMARY REPORT', PAD + 16, y + 26);
      if (motm) {
        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`MOTM: ${motm.name}`, W - PAD - 16, y + 26);
        ctx.textAlign = 'left';
      }
      y += 58;

      if (sections.length === 0) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '16px sans-serif';
        ctx.fillText('No ball-by-ball records available yet for this match.', PAD, y + 36);
        y += 90;
      }

      sections.forEach((sec) => {
        const batTeam = teamsById.get(sec.computed.battingTeamId);
        const runs = sec.computed.runs || sec.summary?.runs || 0;
        const wkts = sec.computed.wickets || sec.summary?.wickets || 0;
        const ovs = sec.computed.legalBalls > 0 ? sec.computed.oversText : sec.summary?.oversText || '0.0';

        // Innings Title Bar
        ctx.fillStyle = '#11223E';
        ctx.fillRect(PAD, y, W - PAD * 2, 46);
        ctx.fillStyle = batTeam?.primaryColor || '#14B8A6';
        ctx.fillRect(PAD, y, 8, 46);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 19px sans-serif';
        ctx.fillText(
          `${sec.num === 1 ? '1st' : '2nd'} Innings — ${batTeam?.name || 'Batting Team'}`,
          PAD + 20,
          y + 29
        );
        ctx.fillStyle = '#FCD34D';
        ctx.font = 'bold 21px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${runs}/${wkts} (${ovs} Ov)`, W - PAD - 16, y + 30);
        ctx.textAlign = 'left';
        y += 54;

        // Batting Header
        ctx.fillStyle = '#091529';
        ctx.fillRect(PAD, y, W - PAD * 2, 32);
        ctx.fillStyle = '#94A3B8';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('BATTER', PAD + 12, y + 21);
        ctx.fillText('DISMISSAL', PAD + 260, y + 21);
        ctx.textAlign = 'right';
        ctx.fillText('R', W - PAD - 240, y + 21);
        ctx.fillText('B', W - PAD - 185, y + 21);
        ctx.fillText('4s', W - PAD - 130, y + 21);
        ctx.fillText('6s', W - PAD - 80, y + 21);
        ctx.fillText('SR', W - PAD - 14, y + 21);
        ctx.textAlign = 'left';
        y += 32;

        if (sec.computed.battingCard.length === 0) {
          ctx.fillStyle = '#64748B';
          ctx.font = '13px sans-serif';
          ctx.fillText('No batters recorded yet.', PAD + 14, y + 22);
          y += ROW_H;
        } else {
          sec.computed.battingCard.forEach((b, idx) => {
            ctx.fillStyle = idx % 2 === 0 ? 'rgba(13, 27, 46, 0.55)' : 'rgba(9, 20, 38, 0.7)';
            ctx.fillRect(PAD, y, W - PAD * 2, ROW_H);
            ctx.fillStyle = '#F8FAFC';
            ctx.font = 'bold 14px sans-serif';
            ctx.fillText(truncateText(ctx, b.name, 230), PAD + 12, y + 22);

            ctx.fillStyle = '#94A3B8';
            ctx.font = '13px sans-serif';
            ctx.fillText(truncateText(ctx, b.dismissalText, 300), PAD + 260, y + 22);

            ctx.textAlign = 'right';
            ctx.font = 'bold 14px monospace';
            ctx.fillStyle = '#FCD34D';
            ctx.fillText(String(b.runs), W - PAD - 240, y + 22);
            ctx.fillStyle = '#CBD5E1';
            ctx.font = '13px monospace';
            ctx.fillText(String(b.balls), W - PAD - 185, y + 22);
            ctx.fillText(String(b.fours), W - PAD - 130, y + 22);
            ctx.fillText(String(b.sixes), W - PAD - 80, y + 22);
            ctx.fillStyle = '#5EEAD4';
            ctx.fillText(String(b.strikeRate), W - PAD - 14, y + 22);
            ctx.textAlign = 'left';
            y += ROW_H;
          });
        }

        // Extras Bar
        ctx.fillStyle = '#0D1C34';
        ctx.fillRect(PAD, y, W - PAD * 2, 30);
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '13px sans-serif';
        ctx.fillText(
          `Extras: ${sec.computed.extras.total} (wd ${sec.computed.extras.wides}, nb ${sec.computed.extras.noballs}, b ${sec.computed.extras.byes}, lb ${sec.computed.extras.legbyes})`,
          PAD + 12,
          y + 20
        );
        y += 32;

        // Fall of Wickets
        if (sec.computed.fallOfWickets.length > 0) {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '12px sans-serif';
          const fowText = sec.computed.fallOfWickets
            .map((f) => `${f.wicketNumber}-${f.scoreAtWicket} (${f.batterName}, ${f.oversText})`)
            .join(' · ');
          ctx.fillText(truncateText(ctx, `FOW: ${fowText}`, W - PAD * 2 - 20), PAD + 12, y + 20);
          y += 32;
        }

        y += 8;

        // Bowling Header
        ctx.fillStyle = '#091529';
        ctx.fillRect(PAD, y, W - PAD * 2, 32);
        ctx.fillStyle = '#94A3B8';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('BOWLER', PAD + 12, y + 21);
        ctx.textAlign = 'right';
        ctx.fillText('O', W - PAD - 240, y + 21);
        ctx.fillText('M', W - PAD - 185, y + 21);
        ctx.fillText('R', W - PAD - 130, y + 21);
        ctx.fillText('W', W - PAD - 80, y + 21);
        ctx.fillText('ECON', W - PAD - 14, y + 21);
        ctx.textAlign = 'left';
        y += 32;

        if (sec.computed.bowlingCard.length === 0) {
          ctx.fillStyle = '#64748B';
          ctx.font = '13px sans-serif';
          ctx.fillText('No bowlers recorded yet.', PAD + 14, y + 22);
          y += ROW_H;
        } else {
          sec.computed.bowlingCard.forEach((bw, idx) => {
            ctx.fillStyle = idx % 2 === 0 ? 'rgba(13, 27, 46, 0.55)' : 'rgba(9, 20, 38, 0.7)';
            ctx.fillRect(PAD, y, W - PAD * 2, ROW_H);
            ctx.fillStyle = '#F8FAFC';
            ctx.font = 'bold 14px sans-serif';
            ctx.fillText(truncateText(ctx, bw.name, 360), PAD + 12, y + 22);

            ctx.textAlign = 'right';
            ctx.font = '13px monospace';
            ctx.fillStyle = '#CBD5E1';
            ctx.fillText(bw.oversText, W - PAD - 240, y + 22);
            ctx.fillText(String(bw.maidens), W - PAD - 185, y + 22);
            ctx.fillText(String(bw.runsConceded), W - PAD - 130, y + 22);
            ctx.font = 'bold 14px monospace';
            ctx.fillStyle = '#FCD34D';
            ctx.fillText(String(bw.wickets), W - PAD - 80, y + 22);
            ctx.fillStyle = '#5EEAD4';
            ctx.fillText(String(bw.economy), W - PAD - 14, y + 22);
            ctx.textAlign = 'left';
            y += ROW_H;
          });
        }

        y += 28;
      });

      // Footer
      ctx.fillStyle = '#64748B';
      ctx.font = '13px sans-serif';
      ctx.fillText('Generated by ScoreGhor Cricket Management', PAD, totalH - 30);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#14B8A6';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('ScoreGhor · Developed by RI', W - PAD, totalH - 30);
      ctx.textAlign = 'left';
    };

    if (reportType === 'summary') {
      void renderSummaryCard();
    } else {
      renderScoreSheet();
    }

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    reportType,
    match,
    season?.name,
    season?.location,
    teamA,
    teamB,
    inn1,
    inn2,
    inn1Team,
    inn2Team,
    motm,
    winnerTeam,
    effectiveBalls,
    playersById,
    teamsById,
  ]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download =
      reportType === 'scoresheet'
        ? `ScoreGhor_ScoreSheet_Match_${match.matchNumber}.png`
        : `ScoreGhor_Winner_Match_${match.matchNumber}.png`;
    a.click();
  };

  const handleCopyText = async () => {
    const lines = [
      `ScoreGhor – ${season?.name || 'Cricket Tournament'} (Match #${match.matchNumber})`,
      `${inn1Team?.shortName || 'T1'}: ${inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.oversText})` : '0/0'}`,
      `${inn2Team?.shortName || 'T2'}: ${inn2 ? `${inn2.runs}/${inn2.wickets} (${inn2.oversText})` : 'Yet to bat'}`,
      match.resultText || 'Match in progress',
      motm ? `Man of the Match: ${motm.name}` : '',
      match.activeScorerName ? `Scorer: ${match.activeScorerName}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    await navigator.clipboard.writeText(lines);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="broadcast-surface flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {reportType === 'scoresheet' ? (
              <FileSpreadsheet className="h-5 w-5 text-teal-400" />
            ) : winnerTeam ? (
              <Trophy className="h-5 w-5 text-amber-400" />
            ) : (
              <Share2 className="h-5 w-5 text-amber-400" />
            )}
            <h3 className="text-base font-bold text-slate-100 sm:text-lg">
              {reportType === 'scoresheet'
                ? t('পূর্ণ স্কোর শিট ইমেজ রিপোর্ট', 'Full Score Sheet Image Report')
                : winnerTeam
                  ? t('অটো উইনার ও সামারি ফটোকার্ড', 'Auto Winner & Summary Card')
                  : t('ম্যাচ সামারি ও স্কোর শিট এক্সপোর্ট', 'Export Match Summary & Score Sheet')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Report Mode Switcher: Summary Card vs Full Score Sheet */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-[#070F1E] p-1">
          <button
            type="button"
            onClick={() => setReportType('summary')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              reportType === 'summary' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            <span>{t('সামারি / উইনার কার্ড', 'Summary / Winner Card')}</span>
          </button>
          <button
            type="button"
            onClick={() => setReportType('scoresheet')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              reportType === 'scoresheet' ? 'bg-teal-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{t('পূর্ণ স্কোর শিট রিপোর্ট', 'Full Score Sheet Report')}</span>
          </button>
        </div>

        {reportType === 'summary' && winnerTeam && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-teal-300">
            <Award className="h-3.5 w-3.5 text-amber-300" />
            <span>
              {winnerTeam.coverPhotoId
                ? t(
                    `${winnerTeam.name}-এর কভার ফটোসহ উইনার কার্ড তৈরি হয়েছে!`,
                    `Winner photocard ready with ${winnerTeam.name}'s cover photo!`
                  )
                : t(
                    `${winnerTeam.name}-এর উইনার কার্ড তৈরি হয়েছে (টিম কভার ফটো সেট করলে ব্যাকগ্রাউন্ডে দেখাবে)।`,
                    `Winner card ready for ${winnerTeam.name} (set a team cover photo to show it as backdrop).`
                  )}
            </span>
          </div>
        )}

        <div className="mt-3 flex-1 overflow-y-auto rounded-xl border border-slate-700 bg-[#070F1E]">
          {loadingBalls && reportType === 'scoresheet' ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {t('স্কোর শিট রিপোর্ট লোড হচ্ছে...', 'Loading score sheet report...')}
            </div>
          ) : (
            <canvas ref={canvasRef} className="h-auto w-full" />
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500"
          >
            <Download className="h-4 w-4" />
            <span>
              {reportType === 'scoresheet'
                ? t('স্কোর শিট রিপোর্ট ডাউনলোড (PNG)', 'Download Score Sheet (PNG)')
                : t('সামারি কার্ড ডাউনলোড (PNG)', 'Download Summary Card (PNG)')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-semibold text-slate-100 hover:bg-slate-700"
          >
            {copied ? <Check className="h-4 w-4 text-teal-400" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? t('কপি হয়েছে', 'Copied') : t('টেক্সট কপি', 'Copy Text')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
