'use client';

import React from 'react';
import { PendingGameEvent } from '@/types/game';

interface EventModalProps {
  event: PendingGameEvent;
  clubFunds: number;
  onSelectChoice: (choiceId: string) => void;
}

const CATEGORY_BADGES: Record<PendingGameEvent['category'], { label: string; cls: string }> = {
  POACH: { label: '引き抜き・移籍', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  TROUBLE: { label: 'トラブル・危機', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  PLAYER: { label: '選手・チーム', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  FINANCE: { label: '経営・広報', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  INTERNATIONAL: { label: '国際大会遠征', cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' },
  OFFSEASON: { label: 'ストーブリーグ', cls: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
};

export default function EventModal({ event, clubFunds, onSelectChoice }: EventModalProps) {
  const badge = CATEGORY_BADGES[event.category];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badge.cls}`}>
              {badge.label}
            </span>
            <h3 className="font-bold text-white text-base">{event.title}</h3>
          </div>
          <span className="text-[11px] font-mono text-amber-300 shrink-0">
            資金: {clubFunds.toLocaleString()} Cr
          </span>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-200 leading-relaxed">{event.description}</p>

          <div className="space-y-2.5">
            {event.choices.map((choice) => {
              const toneBorder =
                choice.tone === 'NEGATIVE'
                  ? 'border-rose-800/70 hover:border-rose-500 bg-rose-950/20'
                  : choice.tone === 'POSITIVE'
                  ? 'border-emerald-800/70 hover:border-emerald-500 bg-emerald-950/20'
                  : 'border-slate-700 hover:border-amber-400 bg-slate-950/60';
              return (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => onSelectChoice(choice.id)}
                  className={`w-full p-3.5 rounded-xl border text-left transition-all cursor-pointer ${toneBorder}`}
                >
                  <p className="font-bold text-sm text-white">{choice.label}</p>
                  <p className="text-xs text-slate-400 mt-1">{choice.effectSummary}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
