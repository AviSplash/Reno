'use client';

import { useState } from 'react';
import { ExternalLink, FileText, Play, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import type { Link } from '@/lib/model';
import { linkKind, makeLink, searchLinks, youtubeEmbed, youtubeId, youtubeStart, youtubeThumb } from '@/lib/links';
import { Modal, cx } from './ui';

export function LinkIcon({ link, size = 13 }: { link: Link; size?: number }) {
  const k = linkKind(link);
  if (k === 'video') return <Play size={size} className="text-red-600" />;
  if (k === 'store') return <ShoppingCart size={size} className="text-emerald-700" />;
  return <FileText size={size} className="text-blue-700" />;
}

export function VideoModal({ link, onClose }: { link: Link; onClose: () => void }) {
  const id = youtubeId(link.url);
  return (
    <Modal title={link.label} onClose={onClose} wide>
      {id ? (
        <div className="aspect-video w-full bg-black">
          <iframe
            className="h-full w-full"
            src={youtubeEmbed(id, youtubeStart(link.url))}
            title={link.label}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      ) : (
        <p className="text-sm">This video can&apos;t be embedded.</p>
      )}
      <a className="btn mt-2" href={link.url} target="_blank" rel="noreferrer noopener">
        <ExternalLink size={13} /> Open on YouTube
      </a>
    </Modal>
  );
}

/** Opens a link: embedded player for YouTube videos, new tab for everything else. */
export function LinkRow({ link, onRemove, readOnly }: { link: Link; onRemove?: () => void; readOnly?: boolean }) {
  const [video, setVideo] = useState(false);
  const yt = youtubeId(link.url);
  return (
    <div className="group flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-zinc-100">
      {yt ? (
        <button onClick={() => setVideo(true)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" title={link.url}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={youtubeThumb(yt)} alt="" className="h-7 w-12 shrink-0 rounded object-cover" loading="lazy" />
          <span className="truncate text-[12px] text-zinc-800">{link.label}</span>
        </button>
      ) : (
        <a href={link.url} target="_blank" rel="noreferrer noopener" className="flex min-w-0 flex-1 items-center gap-1.5" title={link.url}>
          <LinkIcon link={link} />
          <span className="truncate text-[12px] text-zinc-800">{link.label}</span>
          <ExternalLink size={11} className="shrink-0 text-zinc-400" />
        </a>
      )}
      {!readOnly && onRemove && (
        <button className="invisible text-zinc-400 group-hover:visible hover:text-red-600" onClick={onRemove} title="Remove link">
          <Trash2 size={12} />
        </button>
      )}
      {video && <VideoModal link={link} onClose={() => setVideo(false)} />}
    </div>
  );
}

export function LinkList({
  links,
  onChange,
  searchQuery,
  disabled,
  compact,
}: {
  links: Link[];
  onChange: (links: Link[]) => void;
  /** offers quick "find at" store/YouTube searches for this text */
  searchQuery?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [err, setErr] = useState('');
  const add = () => {
    const l = makeLink(url, label);
    if (!l) {
      setErr('Not a valid web address');
      return;
    }
    onChange([...links, l]);
    setUrl('');
    setLabel('');
    setErr('');
  };
  const searches = searchQuery ? searchLinks(searchQuery).filter((s) => ['Home Depot', "Lowe's", 'Amazon', 'YouTube how-to'].includes(s.label)) : [];
  return (
    <div className="space-y-1">
      {links.length === 0 && <p className="text-[12px] text-zinc-500">No links yet.</p>}
      {links.map((l) => (
        <LinkRow key={l.id} link={l} readOnly={disabled} onRemove={() => onChange(links.filter((x) => x.id !== l.id))} />
      ))}
      {!disabled && (
        <div className={cx('space-y-1 pt-1', compact && 'pt-0')}>
          <div className="flex gap-1">
            <input
              className={cx('inp', err && 'inp-bad')}
              placeholder="Paste a YouTube, guide or store link"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') add();
              }}
            />
            <button className="btn" onClick={add} disabled={!url.trim()} title="Add link">
              <Plus size={13} />
            </button>
          </div>
          {url.trim() && (
            <input
              className="inp"
              placeholder="Label (optional)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') add();
              }}
            />
          )}
          {err && <p className="text-[11px] text-red-600">{err}</p>}
        </div>
      )}
      {searches.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-1">
          <span className="flex items-center gap-1 text-[11px] text-zinc-500">
            <Search size={11} /> Find:
          </span>
          {searches.map((s) => (
            <span key={s.label} className="inline-flex items-center overflow-hidden rounded border border-zinc-300 text-[11px]">
              <a className="px-1.5 py-0.5 hover:bg-zinc-100" href={s.url} target="_blank" rel="noreferrer noopener">
                {s.label}
              </a>
              {!disabled && (
                <button
                  className="border-l border-zinc-300 px-1 py-0.5 text-zinc-500 hover:bg-zinc-100"
                  title="Save this search as a link"
                  onClick={() => onChange([...links, { ...makeLink(s.url, `${s.label}: ${searchQuery}`, s.kind)! }])}
                >
                  <Plus size={10} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
