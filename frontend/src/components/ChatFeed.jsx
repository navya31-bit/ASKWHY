import { useEffect, useRef } from 'react';
import { Compass } from 'lucide-react';
import ClarityBriefCard from './ClarityBriefCard';

export default function ChatFeed({ messages, isLoading, isComplete, clarityBrief, track }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isComplete, clarityBrief]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5">
        {messages.map((msg) => {
          if (msg.role === 'notice') {
            return (
              <div key={msg.id} className="flex justify-center">
                <span className="rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-medium text-stone-500">
                  {msg.content}
                </span>
              </div>
            );
          }

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs sm:max-w-[78%]">
                  {msg.content}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-white shadow-2xs">
                <Compass className="h-4 w-4" />
              </div>
              <div className="max-w-[88%] rounded-2xl rounded-tl-sm border border-stone-200/90 bg-white px-4 py-3 shadow-2xs sm:max-w-[85%]">
                {(msg.step || msg.dimension) && (
                  <div className="mb-1 flex items-center gap-1.5">
                    {msg.step && (
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                        {msg.isComplete ? 'Summary' : `Question ${msg.step}`}
                      </span>
                    )}
                    {msg.dimension && !msg.isComplete && (
                      <span className="text-[11px] text-stone-400">· {msg.dimension}</span>
                    )}
                  </div>
                )}
                <p className="text-sm leading-relaxed text-stone-800">{msg.content}</p>
              </div>
            </div>
          );
        })}

        {/* Loading indicator bubble */}
        {isLoading && (
          <div className="flex items-start gap-2.5" role="status" aria-label="AskWhy is thinking">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-white shadow-2xs">
              <Compass className="h-4 w-4" />
            </div>
            <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-stone-200/90 bg-white px-4 py-3 shadow-2xs">
              <span className="typing-dot h-2 w-2 rounded-full bg-indigo-500" />
              <span className="typing-dot h-2 w-2 rounded-full bg-indigo-500" />
              <span className="typing-dot h-2 w-2 rounded-full bg-indigo-500" />
              <span className="ml-1 text-xs font-medium text-stone-400">Reflecting…</span>
            </div>
          </div>
        )}

        {/* Clarity Brief Card */}
        {isComplete && clarityBrief && (
          <ClarityBriefCard brief={clarityBrief} track={track} />
        )}

        <div ref={bottomRef} className="h-1" />
      </div>
    </div>
  );
}
