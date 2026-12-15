import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Edit2,
  FolderOpen,
  LogOut,
  PlusCircle,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { fetchMySeasonStaffDoc } from '../services/staffService';
import { ROLE_LABELS_BN, SeasonConfig, SEASON_STATUS_BN, SEASON_STATUS_EN } from '../types/npl';
import { FirestoreAvatar } from './FirestoreAvatar';

interface StaffLoginModalProps {
  isOpen: boolean;
  seasons: SeasonConfig[];
  onClose: () => void;
  onCreateNewTournament: () => void;
  onOpenTournament: (seasonId: string) => void;
}

export const StaffLoginModal: React.FC<StaffLoginModalProps> = ({
  isOpen,
  seasons,
  onClose,
  onCreateNewTournament,
  onOpenTournament,
}) => {
  const {
    user,
    role,
    roleLoading,
    needsDisplayName,
    displayNameLoading,
    effectiveDisplayName,
    saveDisplayName,
    signInWithGoogle,
    logout,
    authError,
    clearAuthError,
  } = useAuth();
  const { lang, t } = useLanguage();

  const [nameInput, setNameInput] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [invitedSeasonIds, setInvitedSeasonIds] = useState<Set<string>>(new Set());
  const [loadingInvited, setLoadingInvited] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNameInput(effectiveDisplayName || user?.displayName || '');
    setEditingName(false);
    setShowPicker(false);
    setNameErr(null);
  }, [isOpen, effectiveDisplayName, user?.displayName]);

  useEffect(() => {
    if (!isOpen || !user?.email || !user.emailVerified || role === 'super_admin' || role === 'admin') {
      return;
    }
    let cancelled = false;
    const email = user.email.toLowerCase();
    setLoadingInvited(true);
    Promise.all(
      seasons.map(async (s) => {
        if (s.ownerUid === user.uid) return s.id;
        try {
          const docRes = await fetchMySeasonStaffDoc(s.id, email);
          return docRes ? s.id : null;
        } catch {
          return null;
        }
      })
    )
      .then((ids) => {
        if (cancelled) return;
        setInvitedSeasonIds(new Set(ids.filter((x): x is string => Boolean(x))));
      })
      .finally(() => {
        if (!cancelled) setLoadingInvited(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.email, user?.emailVerified, user?.uid, role, seasons]);

  if (!isOpen) return null;

  const isGlobalAdmin = role === 'super_admin' || role === 'admin';
  const manageableSeasons = isGlobalAdmin
    ? seasons
    : seasons.filter(
        (s) => s.ownerUid === user?.uid || invitedSeasonIds.has(s.id) || role !== 'visitor'
      );

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameErr(null);
    setSavingName(true);
    try {
      await saveDisplayName(nameInput);
      setEditingName(false);
    } catch (err) {
      setNameErr(err instanceof Error ? err.message : t('নাম সেভ করতে ব্যর্থ।', 'Failed to save name.'));
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-login-title"
    >
      <div className="broadcast-surface flex max-h-[90dvh] w-full max-w-md flex-col rounded-2xl p-6 shadow-2xl overflow-y-auto">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 id="staff-login-title" className="text-lg font-bold text-slate-100">
                {t('ScoreGhor অ্যাকাউন্ট ও প্যানেল', 'ScoreGhor Account & Panel')}
              </h2>
              <p className="text-xs text-slate-400">
                {t('Google Sign-In দ্বারা নিরাপদ যাচাই', 'Verified securely via Google Sign-In')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              clearAuthError();
              onClose();
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('বন্ধ করুন', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {authError && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
            {authError}
          </div>
        )}

        {!user ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm leading-relaxed text-slate-300">
              {t(
                'নতুন টুর্নামেন্ট তৈরি করতে অথবা চলমান টুর্নামেন্টে Admin, Scorer বা Team Manager হিসেবে কাজ করতে Google দিয়ে সাইন ইন করুন।',
                'Sign in with Google to create a new tournament or manage an ongoing tournament as Admin, Scorer, or Team Manager.'
              )}
            </p>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="flex w-full min-h-[48px] items-center justify-center gap-3 rounded-xl bg-white px-5 py-3 text-sm font-bold text-slate-900 shadow-md transition-transform active:scale-[0.99] hover:bg-slate-100"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{t('Google দিয়ে সাইন ইন করুন', 'Sign in with Google')}</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Account Summary */}
            <div className="rounded-xl border border-slate-800 bg-[#070F1E] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-slate-400">{t('স্বাগতম', 'Signed in as')}</div>
                  <div className="mt-0.5 truncate font-bold text-white">
                    {effectiveDisplayName || user.displayName || 'User'}
                  </div>
                  <div className="font-mono-num truncate text-xs text-slate-400">{user.email}</div>
                </div>
                {!needsDisplayName && !editingName && (
                  <button
                    type="button"
                    onClick={() => setEditingName(true)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                    title={t('নাম পরিবর্তন', 'Edit Display Name')}
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {role !== 'visitor' && (
                <div className="mt-2.5 flex items-center justify-between border-t border-slate-800 pt-2.5 text-xs">
                  <span className="text-slate-400">{t('গ্লোবাল রোল', 'Global Role')}</span>
                  <span className="font-semibold text-teal-300">
                    {roleLoading ? t('যাচাই হচ্ছে...', 'Verifying...') : ROLE_LABELS_BN[role]}
                  </span>
                </div>
              )}
            </div>

            {/* First-time Display Name Prompt OR Name Edit */}
            {!displayNameLoading && (needsDisplayName || editingName) ? (
              <form onSubmit={(e) => void handleSaveName(e)} className="space-y-3 rounded-xl border border-teal-500/40 bg-teal-950/20 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-teal-300">
                  <UserCheck className="h-4 w-4" />
                  <span>
                    {needsDisplayName
                      ? t('আপনার ডিসপ্লে নাম সেট করুন (প্রথমবার)', 'Set Your Display Name (First Time)')
                      : t('আপনার নাম আপডেট করুন', 'Update Display Name')}
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  {t(
                    'ম্যাচ স্কোরিং ও টুর্নামেন্টে এই নামটি আপনার পরিচয় হিসেবে দেখানো হবে।',
                    'This name will be shown whenever you score a match or manage a tournament.'
                  )}
                </p>
                {nameErr && <p className="text-xs text-rose-300">{nameErr}</p>}
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={t('যেমন: Md. Rahat', 'e.g. Md. Rahat')}
                  className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070F1E] px-3.5 text-sm text-white"
                />
                <div className="flex gap-2">
                  {!needsDisplayName && (
                    <button
                      type="button"
                      onClick={() => setEditingName(false)}
                      className="min-h-[40px] flex-1 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingName}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500"
                  >
                    <Check className="h-4 w-4" />
                    <span>{savingName ? t('সেভ হচ্ছে...', 'Saving...') : t('নাম সেভ করুন', 'Save Name')}</span>
                  </button>
                </div>
              </form>
            ) : !showPicker ? (
              /* 2 POST-LOGIN OPTIONS: Create New Tournament OR Open Ongoing / Previous Tournament */
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-400">
                  {t('আপনি কী করতে চান?', 'Choose an option to continue')}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onCreateNewTournament();
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-teal-500/40 bg-teal-600/15 p-4 text-left transition-colors hover:bg-teal-600/25"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500 text-slate-950">
                      <PlusCircle className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">
                        {t('নতুন টুর্নামেন্ট তৈরি করুন', 'Create New Tournament')}
                      </div>
                      <div className="text-xs text-slate-300">
                        {t(
                          'নাম, লোগো, লোকেশন, পয়েন্ট ও ক্যাটাগরি সেট করে শুরু করুন',
                          'Set name, logo, location, points & optional categories'
                        )}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-teal-300" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowPicker(true)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-left transition-colors hover:bg-amber-500/20"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-slate-950">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">
                        {t('চলমান / পূর্ববর্তী টুর্নামেন্টে যান', 'Open Ongoing / Previous Tournament')}
                      </div>
                      <div className="text-xs text-slate-300">
                        {loadingInvited
                          ? t('টুর্নামেন্ট লোড হচ্ছে...', 'Checking tournaments...')
                          : t(
                              `ম্যানেজ, এডিট বা স্কোরিং করার জন্য টুর্নামেন্ট বেছে নিন (${manageableSeasons.length})`,
                              `Pick a tournament to manage, edit, or score (${manageableSeasons.length})`
                            )}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-amber-300" />
                </button>
              </div>
            ) : (
              /* Tournament Picker List */
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-300">
                    {t('টুর্নামেন্ট নির্বাচন করুন', 'Select Tournament')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPicker(false)}
                    className="text-xs font-medium text-teal-300 hover:underline"
                  >
                    {t('← পেছনে যান', '← Back')}
                  </button>
                </div>

                {manageableSeasons.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#070F1E] p-4 text-center text-xs text-slate-400">
                    {t(
                      'আপনার কোনো চলমান বা অনুমোদিত টুর্নামেন্ট নেই। নতুন টুর্নামেন্ট তৈরি করুন অথবা অ্যাডমিনকে আপনার ইমেইল যোগ করতে বলুন।',
                      'No tournaments found for your account yet. Create a new tournament or ask an Admin to add your email.'
                    )}
                  </div>
                ) : (
                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {manageableSeasons.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          onOpenTournament(s.id);
                          onClose();
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070F1E] p-3 text-left transition-colors hover:border-teal-400/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FirestoreAvatar photoId={s.logoPhotoId} alt={s.name} sizeClass="h-9 w-9" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-white">{s.name}</div>
                            <div className="text-[11px] text-slate-400">
                              {s.year} · {lang === 'bn' ? SEASON_STATUS_BN[s.status] : SEASON_STATUS_EN[s.status]}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-teal-300" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              <LogOut className="h-4 w-4" />
              <span>{t('সাইন আউট', 'Sign Out')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
