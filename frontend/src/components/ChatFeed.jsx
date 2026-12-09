import { useEffect, useRef, useState } from 'react';
import { Compass, Pencil, Check, X } from 'lucide-react';
import ClarityBriefCard from './ClarityBriefCard';

export default function ChatFeed({
  messages,
  isLoading,
  isComplete,
  clarityBrief,
  track,
  onEditTurn,
}) {
  const bottomRef = useRef(null);
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isComplete, clarityBrief]);

  const startEditing = (msg) => {
    if (isLoading) return;
    setEditingMsgId(msg.id);
    setEditDraft(msg.content);
  };

  const cancelEditing = () => {
    setEditingMsgId(null);
    setEditDraft('');
  };

  const submitEdit = (turnIndex) => {
    const trimmed = editDraft.trim();
    if (!trimmed || isLoading || !onEditTurn) return;
    setEditingMsgId(null);
    setEditDraft('');
    onEditTurn(turnIndex, trimmed);
  };

  let userTurnCounter = 0;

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
            const turnIndex = userTurnCounter;
            userTurnCounter += 1;
            const isEditing = editingMsgId === msg.id;

            return (
              <div key={msg.id} className="flex flex-col items-end gap-1">
                {isEditing ? (
                  <div className="w-full max-w-[90%] rounded-2xl rounded-br-sm border border-indigo-300 bg-white p-3 shadow-xs sm:max-w-[80%]">
                    <textarea
                      rows={2}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          submitEdit(turnIndex);
                        } else if (e.key === 'Escape') {
                          cancelEditing();
                        }
                      }}
                      disabled={isLoading}
                      aria-label="Edit answer"
                      className="w-full resize-none rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-2 text-sm text-stone-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={cancelEditing}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => submitEdit(turnIndex)}
                        disabled={isLoading || !editDraft.trim()}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-stone-300 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save &amp; Rewind</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs sm:max-w-[78%]">
                      {msg.content}
                    </div>
                    {onEditTurn && (
                      <button
                        type="button"
                        onClick={() => startEditing(msg)}
                        disabled={isLoading}
                        aria-label={`Edit answer ${turnIndex + 1}`}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-stone-700 cursor-pointer disabled:opacity-40"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </>
                )}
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
