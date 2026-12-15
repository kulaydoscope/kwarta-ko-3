import { useEffect, useState } from 'react';
import { ExternalLink, ImageOff, Loader2, X } from 'lucide-react';

interface ImageViewerModalProps {
  isOpen: boolean;
  imageUrl: string | null;
  title: string;
  subtitle?: string;
  onClose: () => void;
}

export function ImageViewerModal({
  isOpen,
  imageUrl,
  title,
  subtitle,
  onClose,
}: ImageViewerModalProps) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setFailed(false);
  }, [isOpen, imageUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !imageUrl) return null;

  const isRemoteUrl = imageUrl.startsWith('https://') || imageUrl.startsWith('http://');

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-viewer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-[#FAF8F2] dark:bg-[#222623] border border-[#E0DBD0] dark:border-[#3A403B] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E0DBD0] dark:border-[#3A403B]">
          <div className="min-w-0">
            <h3
              id="image-viewer-title"
              className="font-display text-sm sm:text-base font-semibold text-[#1D211E] dark:text-[#EFECE3] truncate"
            >
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-[#6B7069] dark:text-[#A4A89F] truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isRemoteUrl && (
              <a
                href={imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] text-xs font-medium text-[#343A35] dark:text-[#E9E6DC] hover:bg-[#ECE8DE] dark:hover:bg-[#2C312D] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open Original</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close image viewer"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl text-[#6B7069] dark:text-[#A4A89F] hover:text-[#1D211E] dark:hover:text-[#EFECE3] hover:bg-[#ECE8DE] dark:hover:bg-[#2C312D] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 min-h-[260px] bg-[#141715] flex items-center justify-center p-4 overflow-auto">
          {loading && !failed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#C4C8BF]">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-xs">Loading image...</span>
            </div>
          )}

          {failed ? (
            <div className="py-12 px-6 text-center max-w-sm space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white/10 text-rose-300 flex items-center justify-center mx-auto">
                <ImageOff className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-white">
                Image could not be loaded
              </p>
              <p className="text-xs text-[#B6BAB1]">
                The file may be unavailable offline or waiting for network access.
              </p>
              {isRemoteUrl && (
                <a
                  href={imageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in New Tab</span>
                </a>
              )}
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={title}
              onLoad={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setFailed(true);
              }}
              className={`max-h-[72vh] w-auto max-w-full object-contain rounded-xl transition-opacity duration-200 ${
                loading ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
