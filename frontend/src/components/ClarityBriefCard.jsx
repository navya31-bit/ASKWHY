import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Target,
  Scale,
  ListChecks,
  Sparkles,
  Columns3,
  Route,
} from 'lucide-react';

function buildBriefMarkdown({ brief, track, comparison, nextSteps, recommendedPath }) {
  const lines = [
    `# AskWhy Clarity Brief${track ? ` — ${track}` : ''}`,
    '',
    '## Goal',
    brief.goal || '',
    '',
    '## Core Tension',
    brief.tension || '',
  ];

  if (recommendedPath) {
    lines.push('', '## Recommended Path', recommendedPath);
  }

  if (comparison.length >= 2) {
    lines.push(
      '',
      '## Option Comparison',
      '| Option | Upside | Trade-off | Best When |',
      '| --- | --- | --- | --- |',
      ...comparison.map(
        (row) =>
          `| ${row.option.replace(/\|/g, '\\|')} | ${row.upside.replace(/\|/g, '\\|')} | ${row.tradeOff.replace(/\|/g, '\\|')} | ${row.bestWhen.replace(/\|/g, '\\|')} |`
      )
    );
  }

  if (nextSteps.length > 0) {
    lines.push(
      '',
      '## Next Steps',
      ...nextSteps.map((step, i) => `${i + 1}. ${step}`)
    );
  }

  lines.push('');
  return lines.join('\n');
}

export default function ClarityBriefCard({ brief, track }) {
  const [copied, setCopied] = useState(false);

  if (!brief) return null;

  const nextSteps = Array.isArray(brief.nextSteps) ? brief.nextSteps : [];
  const recommendedPath =
    typeof brief.recommendedPath === 'string' ? brief.recommendedPath.trim() : '';
  const comparison = Array.isArray(brief.comparison)
    ? brief.comparison.filter(
        (item) => item && item.option && item.upside && item.tradeOff && item.bestWhen
      )
    : [];
  const hasComparison = comparison.length >= 2;

  const handleCopy = async () => {
    const lines = [
      `ASKWHY CLARITY BRIEF${track ? ` — ${track}` : ''}`,
      '',
      'GOAL',
      brief.goal || '',
      '',
      'CORE TENSION',
      brief.tension || '',
      ...(recommendedPath ? ['', 'RECOMMENDED PATH', recommendedPath] : []),
      ...(hasComparison
        ? [
            '',
            'OPTION COMPARISON',
            ...comparison.map(
              (item) =>
                `- ${item.option}: Upside: ${item.upside} | Trade-off: ${item.tradeOff} | Best when: ${item.bestWhen}`
            ),
          ]
        : []),
      '',
      'NEXT STEPS',
      ...nextSteps.map((step, i) => `${i + 1}. ${step}`),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = lines.join('\n');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadMarkdown = () => {
    const markdown = buildBriefMarkdown({
      brief,
      track,
      comparison,
      nextSteps,
      recommendedPath,
    });
    const slug = (track || 'clarity-brief')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `askwhy-${slug || 'clarity-brief'}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Clarity Brief"
      className="mt-4 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-emerald-950">Clarity Brief</h3>
            {track && <p className="text-xs text-emerald-700">{track}</p>}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100/70 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download .md</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              copied
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100/70'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Brief</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="space-y-5 p-5">
        {/* Goal */}
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <Target className="h-3.5 w-3.5 text-indigo-500" />
            <span>Goal</span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-800 font-medium">
            {brief.goal}
          </p>
        </div>

        {/* Tension */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/80 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <Scale className="h-3.5 w-3.5 text-amber-600" />
            <span>Core Tension</span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-700">
            {brief.tension}
          </p>
        </div>

        {/* Recommended Path (rendered when present in brief) */}
        {recommendedPath && (
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
              <Route className="h-3.5 w-3.5 text-indigo-600" />
              <span>Recommended Path</span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed font-medium text-indigo-950">
              {recommendedPath}
            </p>
          </div>
        )}

        {/* Option Comparison Matrix (rendered when 2+ options are present) */}
        {hasComparison && (
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
              <Columns3 className="h-3.5 w-3.5 text-indigo-500" />
              <span>Option Comparison</span>
            </div>

            {/* Mobile stacked cards */}
            <div className="mt-2.5 space-y-2.5 md:hidden">
              {comparison.map((row, idx) => (
                <div
                  key={`${row.option}-${idx}`}
                  className="rounded-xl border border-stone-200/90 bg-stone-50/60 p-3.5 space-y-2"
                >
                  <p className="text-sm font-semibold text-stone-900">{row.option}</p>
                  <div className="space-y-1.5 text-xs leading-relaxed">
                    <p className="text-stone-700">
                      <span className="font-semibold text-emerald-700">Upside: </span>
                      {row.upside}
                    </p>
                    <p className="text-stone-700">
                      <span className="font-semibold text-amber-700">Trade-off: </span>
                      {row.tradeOff}
                    </p>
                    <p className="text-stone-700">
                      <span className="font-semibold text-indigo-700">Best when: </span>
                      {row.bestWhen}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop responsive comparison table */}
            <div className="mt-2.5 hidden overflow-hidden rounded-xl border border-stone-200/90 md:block">
              <table className="w-full border-collapse text-left text-xs leading-relaxed">
                <thead className="bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <tr>
                    <th className="border-b border-stone-200/80 px-3.5 py-2.5">Option</th>
                    <th className="border-b border-stone-200/80 px-3.5 py-2.5">Upside</th>
                    <th className="border-b border-stone-200/80 px-3.5 py-2.5">Trade-off</th>
                    <th className="border-b border-stone-200/80 px-3.5 py-2.5">Best When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/70 bg-white">
                  {comparison.map((row, idx) => (
                    <tr key={`${row.option}-${idx}`} className="align-top">
                      <td className="px-3.5 py-3 font-semibold text-stone-900">{row.option}</td>
                      <td className="px-3.5 py-3 text-stone-700">{row.upside}</td>
                      <td className="px-3.5 py-3 text-stone-700">{row.tradeOff}</td>
                      <td className="px-3.5 py-3 text-stone-700">{row.bestWhen}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3 Next Steps */}
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <ListChecks className="h-3.5 w-3.5 text-emerald-600" />
            <span>Next Steps</span>
          </div>
          <ol className="mt-2.5 space-y-2.5">
            {nextSteps.map((stepText, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700 border border-indigo-200/80">
                  {idx + 1}
                </span>
                <span className="text-sm leading-relaxed text-stone-700">{stepText}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
