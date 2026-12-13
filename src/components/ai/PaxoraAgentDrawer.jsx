import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bot, Send, Loader2, Sparkles, CheckCircle2, XCircle, Plus, History, ShieldAlert } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiFetch } from '@/lib/apiClient';
import { toast } from 'sonner';

const PROMPTS_BY_ROLE = {
  superadmin: [
    'Summarize platform health and active schools',
    'Which schools have failing or backed-up emails?',
    'List schools with subscriptions expiring within 14 days',
    'Check recent critical error logs',
  ],
  admin: [
    "Give me today's attendance summary",
    'Summarize unpaid fees and top student balances',
    'Check email queue delivery status',
    'Draft a PTA reminder announcement to parents',
  ],
  staff: [
    "What is today's attendance summary?",
    'Show recent school announcements',
    'Check student academic performance trends',
  ],
  parent: [
    "Summarize my child's latest academic results",
    'Show recent school announcements',
  ],
  student: [
    'Summarize my recent subject performance',
    'Show recent school announcements',
  ],
};

export default function PaxoraAgentDrawer({
  scope = 'school',
  userRole = 'admin',
  externalOpen = undefined,
  onExternalOpenChange = undefined,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = useCallback(
    (next) => {
      if (onExternalOpenChange) onExternalOpenChange(next);
      else setInternalOpen(next);
    },
    [onExternalOpenChange]
  );

  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState([]);
  const [pendingActions, setPendingActions] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [actingId, setActingId] = useState('');
  const scrollRef = useRef(null);

  const suggestions = PROMPTS_BY_ROLE[scope === 'superadmin' ? 'superadmin' : userRole] || PROMPTS_BY_ROLE.admin;
  const title = scope === 'superadmin' ? 'PaxoraOps AI Copilot' : 'Paxora AI Assistant';

  const loadConversations = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/ai/agent/conversations?scope=${scope}`);
      setConversations(res?.conversations || []);
    } catch {
      setConversations([]);
    }
  }, [scope]);

  useEffect(() => {
    if (open) {
      loadConversations();
    }
  }, [open, loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pendingActions, sending]);

  const startNewChat = () => {
    setConversationId('');
    setMessages([]);
    setPendingActions([]);
  };

  const selectConversation = async (id) => {
    if (!id || id === 'new') {
      startNewChat();
      return;
    }
    setConversationId(id);
    try {
      const res = await apiFetch(`/api/ai/agent/conversations/${id}/messages`);
      setMessages(res?.messages || []);
      setPendingActions(res?.pendingActions || []);
    } catch {
      toast.error('Could not load conversation history');
    }
  };

  const sendMessage = async (textOverride) => {
    const text = (typeof textOverride === 'string' ? textOverride : input).trim();
    if (!text || sending) return;

    if (typeof textOverride !== 'string') setInput('');
    const nextUserMsg = { id: `tmp-${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, nextUserMsg]);
    setSending(true);

    try {
      const endpoint = scope === 'superadmin' ? '/api/ai/superadmin/chat' : '/api/ai/agent/chat';
      const historyPayload = messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          conversationId: conversationId || undefined,
          history: historyPayload,
        }),
      });

      if (res?.conversationId) setConversationId(res.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          content: res?.reply || 'Completed.',
          tool_calls: res?.toolsUsed?.length ? { tools: res.toolsUsed } : null,
        },
      ]);
      if (Array.isArray(res?.pendingActions) && res.pendingActions.length > 0) {
        setPendingActions((prev) => [...res.pendingActions, ...prev]);
      }
      loadConversations();
    } catch (err) {
      const friendly =
        err?.code === 'GEMINI_NOT_CONFIGURED'
          ? 'Gemini AI is not configured on this server yet. Add GEMINI_API_KEY in server secrets to activate live AI responses.'
          : err?.message || 'Unable to process AI request right now.';
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: 'assistant', content: friendly },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleConfirmAction = async (action) => {
    setActingId(action.id);
    try {
      const res = await apiFetch('/api/ai/agent/confirm', {
        method: 'POST',
        body: JSON.stringify({ actionId: action.id, fallbackAction: action }),
      });
      setPendingActions((prev) =>
        prev.map((a) => (a.id === action.id ? { ...a, status: 'executed', execution_result: res?.result } : a))
      );
      toast.success('Action executed cleanly');
      setMessages((prev) => [
        ...prev,
        {
          id: `exec-${Date.now()}`,
          role: 'assistant',
          content: `Confirmed and executed **${action.title}**.`,
        },
      ]);
    } catch (err) {
      toast.error(err?.message || 'Could not execute action');
    } finally {
      setActingId('');
    }
  };

  const handleCancelAction = async (actionId) => {
    setActingId(actionId);
    try {
      await apiFetch('/api/ai/agent/cancel', {
        method: 'POST',
        body: JSON.stringify({ actionId }),
      });
      setPendingActions((prev) =>
        prev.map((a) => (a.id === actionId ? { ...a, status: 'cancelled' } : a))
      );
      toast.info('Staged action cancelled');
    } catch {
      // Ignore
    } finally {
      setActingId('');
    }
  };

  return (
    <>
      {externalOpen === undefined && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Open ${title}`}
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 lg:right-6 z-40 min-h-[44px] px-4 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-lg shadow-slate-900/20 flex items-center gap-2 text-xs font-semibold hover:opacity-95 transition-opacity"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{scope === 'superadmin' ? 'Ops AI' : 'Paxora AI'}</span>
        </button>
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col p-0 gap-0">
          <SheetHeader className="px-4 py-3.5 border-b border-border pr-12 text-left">
            <div className="flex items-center justify-between gap-2">
              <SheetTitle className="flex items-center gap-2 text-sm font-bold">
                <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </span>
                <span>{title}</span>
              </SheetTitle>
              <Button variant="ghost" size="sm" onClick={startNewChat} className="h-8 px-2.5 text-xs rounded-full">
                <Plus className="w-3.5 h-3.5 mr-1" /> New
              </Button>
            </div>
            {conversations.length > 0 && (
              <div className="pt-2 flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <Select value={conversationId || 'new'} onValueChange={selectConversation}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Recent conversations" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">New conversation</SelectItem>
                    {conversations.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.title || 'Conversation'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-muted/40 border border-border text-xs text-muted-foreground leading-relaxed">
                  {scope === 'superadmin'
                    ? 'Inspect live platform health, diagnose failing school email queues, audit expiring plans, or stage operational actions with confirmation.'
                    : 'Ask about school metrics, attendance, fee balances, or stage announcements with explicit confirmation before sending.'}
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                  Suggested Prompts
                </p>
                <div className="grid gap-2">
                  {suggestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="min-h-[44px] text-left px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-muted/50 text-xs font-medium text-foreground transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.role === 'user';
              const tools = m.tool_calls?.tools || [];
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground'
                        : 'bg-muted/50 border border-border text-foreground'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <ReactMarkdown className="prose prose-xs max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                        {m.content}
                      </ReactMarkdown>
                    )}
                  </div>
                  {!isUser && tools.length > 0 && (
                    <p className="text-[10px] text-muted-foreground mt-1 px-1">
                      Verified via {tools.join(', ')}
                    </p>
                  )}
                </div>
              );
            })}

            {pendingActions.map((action) => (
              <div
                key={action.id}
                className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-foreground">{action.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{action.summary}</p>
                  </div>
                </div>
                {action.status === 'pending' ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleConfirmAction(action)}
                      disabled={actingId === action.id}
                      className="flex-1 rounded-full min-h-[40px] text-xs"
                    >
                      {actingId === action.id ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      )}
                      Confirm &amp; Execute
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCancelAction(action.id)}
                      disabled={actingId === action.id}
                      className="rounded-full min-h-[40px] text-xs px-3"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Cancel
                    </Button>
                  </div>
                ) : (
                  <p className="text-[11px] font-semibold text-muted-foreground capitalize">
                    Status: {action.status}
                  </p>
                )}
              </div>
            ))}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Thinking and checking live workspace data...</span>
              </div>
            )}
            <div ref={scrollRef} />
          </div>

          <div className="p-3 border-t border-border bg-background safe-area-bottom">
            <div className="flex gap-2 items-end">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={
                  scope === 'superadmin'
                    ? 'Ask about schools, failing queues, or errors...'
                    : 'Ask Paxora AI or draft an update...'
                }
                rows={1}
                className="resize-none min-h-[44px] max-h-28 text-sm"
                disabled={sending}
              />
              <Button
                type="button"
                size="icon"
                onClick={() => sendMessage()}
                disabled={!input.trim() || sending}
                aria-label="Send message"
                className="h-11 w-11 rounded-full shrink-0"
              >
                <Send className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
