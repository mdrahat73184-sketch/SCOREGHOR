import React, { useEffect, useRef, useState } from 'react';
import { Award, Check, Copy, Download, Share2, Trophy, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { fetchPhotoDataUrl } from '../services/photoService';
import { MatchRecord, PlayerRecord, SeasonConfig, TeamRecord } from '../types/npl';

interface ShareResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  match: MatchRecord;
  season: SeasonConfig | null;
  teamA?: TeamRecord;
  teamB?: TeamRecord;
  players: PlayerRecord[];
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

export const ShareResultModal: React.FC<ShareResultModalProps> = ({
  isOpen,
  onClose,
  match,
  season,
  teamA,
  teamB,
  players,
}) => {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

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

    const renderCard = async () => {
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

      // Base background
      const baseGrad = ctx.createLinearGradient(0, 0, W, H);
      baseGrad.addColorStop(0, '#070F1E');
      baseGrad.addColorStop(1, '#0F223D');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, W, H);

      // Winning Team Cover Photo hero backdrop if available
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

        // Dark broadcast scrim over cover photo for readable contrast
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

      // Gold/Teal frame
      ctx.strokeStyle = winnerTeam ? '#F59E0B' : '#14B8A6';
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, W - 36, H - 36);

      // Brand + Season Header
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

      // Winning Team Spotlight Banner (when match has winner)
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

      // Team 1 Box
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

      // Team 2 Box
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

      // Result Banner
      ctx.fillStyle = '#F59E0B';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(match.resultText || 'LIVE MATCH UPDATE', 48, 466);

      // Footer strip: MOTM + Scorer attribution
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '18px sans-serif';
      const footerParts: string[] = [];
      if (motm) footerParts.push(`MOTM: ${motm.name} (${motm.batch})`);
      if (match.activeScorerName) footerParts.push(`Scorer: ${match.activeScorerName}`);
      ctx.fillText(footerParts.join('   ·   ') || 'ScoreGhor Official Match Card', 48, 508);
    };

    void renderCard();
    return () => {
      cancelled = true;
    };
  }, [isOpen, match, season?.name, season?.location, teamA, teamB, inn1, inn2, inn1Team, inn2Team, motm, winnerTeam]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `ScoreGhor_Winner_Match_${match.matchNumber}.png`;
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="broadcast-surface w-full max-w-2xl rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {winnerTeam ? (
              <Trophy className="h-5 w-5 text-amber-400" />
            ) : (
              <Share2 className="h-5 w-5 text-amber-400" />
            )}
            <h3 className="text-lg font-bold text-slate-100">
              {winnerTeam
                ? t('অটো উইনার ফটোকার্ড (Winner Card)', 'Auto Winner Photocard')
                : t('শেয়ারযোগ্য ম্যাচ রেজাল্ট কার্ড', 'Shareable Match Result Card')}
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

        {winnerTeam && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-teal-300">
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

        <div className="mt-4 overflow-hidden rounded-xl border border-slate-700 bg-[#070F1E]">
          <canvas ref={canvasRef} className="h-auto w-full" />
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500"
          >
            <Download className="h-4 w-4" />
            <span>{t('ফটোকার্ড ডাউনলোড (PNG)', 'Download Photocard (PNG)')}</span>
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
