import React, { useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  X,
  Download,
  FileText,
  Loader2,
  AlertCircle,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { formatUserError } from '../../utils/errorSanitizer';
import { isTrustedPdfFetchUri } from '../../utils/url';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface SecurePdfViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Async resolver or direct URL for the PDF (fetched into a Blob so raw Supabase URLs/tokens are never exposed) */
  pdfUrl?: string | null;
  resolveUrl?: () => Promise<string | null>;
  teamName: string;
  submissionNumber: string | number;
  title?: string;
}

function sanitizeFilenamePart(value: string | number): string {
  return Array.from(String(value || 'Unknown').trim())
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && !'<>:"/\\|?*'.includes(ch);
    })
    .join('')
    .replace(/\s+/g, '_');
}

export const SecurePdfViewerModal: React.FC<SecurePdfViewerModalProps> = ({
  isOpen,
  onClose,
  pdfUrl,
  resolveUrl,
  teamName,
  submissionNumber,
  title,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.0);
  const [containerWidth, setContainerWidth] = useState<number>(760);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const downloadFilename = `${sanitizeFilenamePart(teamName)}_${sanitizeFilenamePart(submissionNumber)}.pdf`;

  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const node = containerRef.current;
    const updateWidth = () => {
      const next = Math.max(280, Math.floor(node.clientWidth - 32));
      setContainerWidth(Math.min(next, 920));
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => updateWidth());
      observer.observe(node);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    let createdUrl: string | null = null;

    const loadPdfBlob = async () => {
      try {
        setLoading(true);
        setError(null);
        setBlobUrl(null);
        setNumPages(0);
        setPageNumber(1);
        setScale(1.0);

        const targetUrl = resolveUrl ? await resolveUrl() : pdfUrl;
        if (!targetUrl || !isTrustedPdfFetchUri(targetUrl)) {
          throw new Error('Document link is unavailable or uses an unverified protocol.');
        }

        const response = await fetch(targetUrl);
        if (!response.ok) {
          throw new Error(`Failed to load document (HTTP ${response.status}).`);
        }

        const arrayBuffer = await response.arrayBuffer();
        if (!active) return;

        const pdfBlob = new Blob([arrayBuffer], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(pdfBlob);
        setBlobUrl(createdUrl);
      } catch (err: unknown) {
        if (active) {
          setError(formatUserError(err, 'Unable to load PDF preview securely.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadPdfBlob();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, pdfUrl, resolveUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!blobUrl) return;
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = downloadFilename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-[#102F48]/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title || downloadFilename}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-card rounded-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden shadow-modal border border-[#D1E2EC] dark:border-[#253B56]">
        {/* Header */}
        <div className="frosted-chrome px-4 sm:px-5 py-3 border-b border-[#D1E2EC] dark:border-[#253B56] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EAF3FA] dark:bg-[#152E47] border border-[#B9D4EA] dark:border-[#2B4B6E] text-[#0B4D88] dark:text-[#72B6F0] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#102F48] dark:text-[#E7F0F7] truncate">
                {title || downloadFilename}
              </h3>
              <div className="flex items-center gap-2 text-[11px] text-[#48647D] dark:text-[#A9BDD0]">
                <span className="inline-flex items-center gap-1 text-[#328F81] dark:text-[#65D0BF] font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Secure In-App Viewer
                </span>
                <span>·</span>
                <span className="font-mono truncate">{downloadFilename}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
            {blobUrl && numPages > 0 && (
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#182B42] text-xs font-semibold text-[#102F48] dark:text-[#E7F0F7]">
                <button
                  type="button"
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  disabled={pageNumber <= 1}
                  aria-label="Previous page"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#223B58] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono px-1 text-[11px]">
                  {pageNumber} / {numPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                  disabled={pageNumber >= numPages}
                  aria-label="Next page"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#223B58] disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span className="mx-1 text-[#D1E2EC] dark:text-[#253B56]">|</span>
                <button
                  type="button"
                  onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
                  aria-label="Zoom out"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#223B58]"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] min-w-[38px] text-center">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
                  aria-label="Zoom in"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#223B58]"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setScale(1.0)}
                  aria-label="Reset zoom"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#223B58]"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownload}
              disabled={!blobUrl || loading}
              className="h-9 px-3.5 rounded-lg bg-[#0B4D88] hover:bg-[#083B68] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF viewer"
              className="w-9 h-9 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#182B42] hover:bg-slate-50 dark:hover:bg-[#223B58] text-[#48647D] dark:text-[#A9BDD0] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div
          ref={containerRef}
          className="flex-1 bg-[#E7F1F6] dark:bg-[#0B1522] relative overflow-y-auto flex justify-center p-4"
        >
          {loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#48647D] dark:text-[#A9BDD0]">
              <Loader2 className="w-8 h-8 animate-spin text-[#0B4D88] dark:text-[#4B9CE2]" />
              <p className="text-xs font-semibold">Loading document securely...</p>
            </div>
          )}

          {!loading && error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-[#FBECEB] border border-[#EABEC3] text-[#B34F5C] flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-[#102F48] dark:text-[#E7F0F7]">Could not render PDF</p>
              <p className="text-xs text-[#48647D] dark:text-[#A9BDD0] max-w-md">{error}</p>
            </div>
          )}

          {!loading && !error && blobUrl && (
            <div className="flex flex-col items-center gap-4 pb-6">
              <Document
                file={blobUrl}
                onLoadSuccess={({ numPages: count }) => {
                  setNumPages(count);
                  setPageNumber((prev) => (prev > count ? 1 : prev));
                }}
                onLoadError={(err) => setError(formatUserError(err, 'Unable to parse PDF document.'))}
                loading={
                  <div className="flex items-center gap-2 py-12 text-xs font-semibold text-[#48647D] dark:text-[#A9BDD0]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Rendering PDF pages...</span>
                  </div>
                }
              >
                <div className="rounded-xl overflow-hidden shadow-card border border-[#D1E2EC] dark:border-[#253B56] bg-white">
                  <Page
                    pageNumber={pageNumber}
                    width={Math.round(containerWidth * scale)}
                    renderAnnotationLayer
                    renderTextLayer
                  />
                </div>
              </Document>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
