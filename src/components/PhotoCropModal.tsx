import React, { useEffect, useState } from 'react';
import { Check, Crop, Move, X, ZoomIn } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { renderCroppedCompressedImage } from '../utils/imageCropper';

interface PhotoCropModalProps {
  isOpen: boolean;
  imageSrc: string;
  title: string;
  aspect?: 'square' | 'cover';
  onCancel: () => void;
  onConfirm: (result: { dataUrl: string; mimeType: 'image/jpeg'; byteSize: number }) => void;
}

export const PhotoCropModal: React.FC<PhotoCropModalProps> = ({
  isOpen,
  imageSrc,
  title,
  aspect = 'square',
  onCancel,
  onConfirm,
}) => {
  const { t } = useLanguage();
  const [zoom, setZoom] = useState(1.05);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setZoom(1.05);
      setOffsetX(0);
      setOffsetY(0);
      setError(null);
    }
  }, [isOpen, imageSrc]);

  if (!isOpen || !imageSrc) return null;

  const isCover = aspect === 'cover';

  const handleApply = async () => {
    setProcessing(true);
    setError(null);
    try {
      const res = await renderCroppedCompressedImage(imageSrc, {
        zoom,
        offsetX,
        offsetY,
        aspect,
      });
      onConfirm(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('ছবি প্রসেস করা যায়নি।', 'Failed to process image.'));
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="broadcast-surface w-full max-w-md rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Crop className="h-5 w-5 shrink-0 text-teal-400" />
            <h3 className="truncate text-base font-bold text-slate-100">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-400">
          {isCover
            ? t(
                '১৬:৯ কভার ফ্রেমে ছবি ঠিক করুন (স্বয়ংক্রিয়ভাবে ১০০ KB-এর নিচে কমপ্রেস হবে)',
                'Adjust photo in 16:9 cover frame (auto-compressed under 100 KB)'
              )
            : t(
                'বর্গাকার ফ্রেমে ছবি ঠিক করুন (স্বয়ংক্রিয়ভাবে ১০০ KB-এর নিচে কমপ্রেস হবে)',
                'Adjust photo in square frame (auto-compressed under 100 KB)'
              )}
        </p>

        <div
          className={`mx-auto mt-4 overflow-hidden rounded-2xl border-2 border-teal-400/60 bg-[#070F1E] ${
            isCover ? 'aspect-video w-full' : 'aspect-square w-56 sm:w-60'
          }`}
        >
          <img
            src={imageSrc}
            alt={t('ক্রপ প্রিভিউ', 'Crop Preview')}
            className="h-full w-full object-cover transition-transform duration-75"
            style={{
              transform: `scale(${zoom}) translate(${-offsetX * 18}%, ${-offsetY * 18}%)`,
            }}
          />
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <ZoomIn className="h-3.5 w-3.5 text-teal-400" />
                <span>Zoom</span>
              </span>
              <span className="font-mono-num">{zoom.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={1}
              max={2.6}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="mt-1 w-full accent-teal-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center gap-1 text-xs text-slate-300">
                <Move className="h-3.5 w-3.5 text-slate-400" />
                <span>{t('ডানে / বামে', 'Left / Right')}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={offsetX}
                onChange={(e) => setOffsetX(Number(e.target.value))}
                className="mt-1 w-full accent-teal-400"
              />
            </div>
            <div>
              <div className="flex items-center gap-1 text-xs text-slate-300">
                <Move className="h-3.5 w-3.5 text-slate-400" />
                <span>{t('উপরে / নিচে', 'Up / Down')}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={offsetY}
                onChange={(e) => setOffsetY(Number(e.target.value))}
                className="mt-1 w-full accent-teal-400"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-medium text-slate-200 hover:bg-slate-700"
          >
            {t('বাতিল', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={processing}
            onClick={() => void handleApply()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            <span>{processing ? t('কমপ্রেস হচ্ছে...', 'Compressing...') : t('ক্রপ সংরক্ষণ', 'Save Crop')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
