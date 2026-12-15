import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, WifiOff } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { db } from '../lib/firebase';
import { onSnapshotsInSync } from 'firebase/firestore';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();
  const wasOfflineRef = useRef(!isOnline);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setJustSynced(false);
      return;
    }
    if (wasOfflineRef.current) {
      const unsub = onSnapshotsInSync(db, () => {
        if (wasOfflineRef.current) {
          wasOfflineRef.current = false;
          setJustSynced(true);
          setTimeout(() => setJustSynced(false), 3000);
        }
      });
      const fallbackTimer = setTimeout(() => {
        if (wasOfflineRef.current) {
          wasOfflineRef.current = false;
          setJustSynced(true);
          setTimeout(() => setJustSynced(false), 3000);
        }
      }, 1500);
      return () => {
        unsub();
        clearTimeout(fallbackTimer);
      };
    }
  }, [isOnline]);

  if (isOnline && !justSynced) return null;

  if (justSynced) {
    return (
      <div
        role="status"
        className="fixed bottom-20 right-3 z-50 flex max-w-fit items-center gap-1.5 rounded-full border border-teal-500/45 bg-teal-950/90 px-3 py-1.5 text-[11px] font-medium text-teal-200 shadow-lg backdrop-blur-md md:bottom-4"
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-400" aria-hidden="true" />
        <span>{t('সিঙ্ক সম্পন্ন', 'Synced')}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      title={t(
        'অফলাইন মোড — লোকালি সেভ হচ্ছে; অনলাইনে এলে অটো আপলোড হবে।',
        'Offline mode — saved locally and synced automatically when online.'
      )}
      className="fixed bottom-20 right-3 z-50 flex max-w-fit items-center gap-1.5 rounded-full border border-amber-500/45 bg-amber-950/90 px-3 py-1.5 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-md md:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
      <span>{t('অফলাইন · লোকাল সেভ', 'Offline · Local')}</span>
    </div>
  );
};
