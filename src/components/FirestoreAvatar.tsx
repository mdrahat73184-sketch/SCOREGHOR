import React, { useEffect, useState } from 'react';
import { Shield, User } from 'lucide-react';
import { fetchPhotoDataUrl, getCachedPhoto } from '../services/photoService';

interface FirestoreAvatarProps {
  photoId?: string;
  alt: string;
  kind?: 'player' | 'team';
  accentColor?: string;
  shortLabel?: string;
  sizeClass?: string;
}

export const FirestoreAvatar: React.FC<FirestoreAvatarProps> = ({
  photoId,
  alt,
  kind = 'player',
  accentColor = '#14B8A6',
  shortLabel,
  sizeClass = 'h-12 w-12',
}) => {
  const [src, setSrc] = useState<string | null>(() => getCachedPhoto(photoId));
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let active = true;
    setErrored(false);
    if (!photoId) {
      setSrc(null);
      return;
    }
    const cached = getCachedPhoto(photoId);
    if (cached) {
      setSrc(cached);
      return;
    }
    void fetchPhotoDataUrl(photoId).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [photoId]);

  if (src && !errored) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className={`${sizeClass} shrink-0 rounded-xl border border-slate-700/70 object-cover bg-[#070F1E]`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-xl border border-slate-700/70 font-display font-bold text-slate-100`}
      style={{
        background: `linear-gradient(135deg, ${accentColor}33, #070F1E)`,
      }}
      aria-label={alt}
    >
      {shortLabel ? (
        <span className="text-xs tracking-wide">{shortLabel.slice(0, 4)}</span>
      ) : kind === 'team' ? (
        <Shield className="h-5 w-5 text-teal-300" aria-hidden="true" />
      ) : (
        <User className="h-5 w-5 text-slate-400" aria-hidden="true" />
      )}
    </div>
  );
};

interface TeamCoverBannerProps {
  coverPhotoId?: string;
  alt: string;
  primaryColor?: string;
  accentColor?: string;
  secondaryColor?: string;
  heightClass?: string;
}

export const TeamCoverBanner: React.FC<TeamCoverBannerProps> = ({
  coverPhotoId,
  alt,
  primaryColor,
  accentColor,
  secondaryColor = '#D4AF37',
  heightClass = 'h-24',
}) => {
  const resolvedPrimary = accentColor || primaryColor || '#14B8A6';
  const [src, setSrc] = useState<string | null>(() => getCachedPhoto(coverPhotoId));
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let active = true;
    setErrored(false);
    if (!coverPhotoId) {
      setSrc(null);
      return;
    }
    const cached = getCachedPhoto(coverPhotoId);
    if (cached) {
      setSrc(cached);
      return;
    }
    void fetchPhotoDataUrl(coverPhotoId).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [coverPhotoId]);

  if (src && !errored) {
    return (
      <div className={`relative w-full overflow-hidden rounded-xl border border-slate-800 ${heightClass}`}>
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setErrored(true)}
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070F1E]/85 via-transparent to-transparent" />
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-xl border border-slate-800/80 ${heightClass}`}
      style={{
        background: `linear-gradient(125deg, ${resolvedPrimary}35 0%, #09172C 55%, ${secondaryColor}28 100%)`,
      }}
      aria-label={alt}
    />
  );
};
