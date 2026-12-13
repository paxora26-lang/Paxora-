import React, { useState, useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Send, Bot, Trash2, BookOpen, FileText, Download, Upload, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import PageHeader from '@/components/shared/PageHeader';
import { apiFetch } from '@/lib/apiClient';

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read PDF file'));
    reader.readAsDataURL(file);
  });
}

/* ─── Typing Indicator ──────────────────────────────────────── */
function TypingIndicator() {
  return (
    <div className="flex gap-3 justify-start">
      <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
        <Bot className="w-4 h-4 text-primary" />
      </div>
      <div className="bg-card border border-border rounded-2xl px-4 py-3">
        <div className="flex gap-1">
          <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:0ms]" />
          <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:150ms]" />
          <span className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}

/* ─── Message Bubble ────────────────────────────────────────── */
function MessageBubble({ message }) {
  const isUser = message.role === 'user';
  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
          <Bot className="w-4 h-4 text-primary" />
        </div>
      )}
      <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${isUser ? 'bg-primary text-primary-foreground' : 'bg-card border border-border text-foreground'}`}>
        {isUser ? (
          <p className="leading-relaxed">{message.content}</p>
        ) : (
          <ReactMarkdown
            className="prose prose-sm max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 prose-p:leading-relaxed"
            components={{
              p: ({ children }) => <p className="my-1">{children}</p>,
              ul: ({ children }) => <ul className="my-1 ml-4 list-disc">{children}</ul>,
              ol: ({ children }) => <ol className="my-1 ml-4 list-decimal">{children}</ol>,
              li: ({ children }) => <li className="my-0.5">{children}</li>,
              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
              h3: ({ children }) => <h3 className="font-semibold mt-2 mb-1">{children}</h3>,
            }}
          >
            {message.content}
          </ReactMarkdown>
        )}
      </div>
    </div>
  );
}

/* ─── Flashcard Component ───────────────────────────────────── */
function FlashcardItem({ card, index }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <div
      onClick={() => setFlipped(!flipped)}
      className="cursor-pointer border border-border rounded-xl p-4 bg-card hover:border-primary/40 transition-all select-none"
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-muted-foreground">Card {index + 1}</span>
        <span className="text-xs text-primary">{flipped ? 'Answer ↑' : 'Tap to reveal'}</span>
      </div>
      <p className="font-semibold text-foreground text-sm">{card.question}</p>
      {flipped && (
        <p className="mt-2 text-sm text-muted-foreground border-t border-border pt-2">{card.answer}</p>
      )}
    </div>
  );
}

/* ─── Flashcards Tab ────────────────────────────────────────── */
function FlashcardsTab({ myProfile }) {
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(10);
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const generate = async () => {
    if (!topic.trim()) return;
    setError('');
    setLoading(true);
    setCards([]);
    try {
      const result = await apiFetch('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Create exactly ${count} study flashcards on the topic: "${topic}". Student name: ${myProfile?.full_name || 'Student'}. Keep answers concise (1-2 sentences).`,
          jsonMode: true,
          responseSchema: {
            type: 'object',
            properties: {
              cards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' },
                  },
                },
              },
            },
          },
        }),
      });
      let parsed = result?.json?.cards || [];
      if ((!Array.isArray(parsed) || parsed.length === 0) && result?.text) {
        try {
          const fallbackJson = JSON.parse(result.text);
          parsed = Array.isArray(fallbackJson) ? fallbackJson : (fallbackJson?.cards || []);
        } catch { /* ignore */ }
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        setError('Could not generate flashcards. Please try again.');
      } else {
        setCards(parsed);
      }
    } catch (err) {
      setError(err?.message || 'Could not generate flashcards. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const downloadCards = () => {
    const lines = cards.map((c, i) =>
      `Card ${i + 1}\nQ: ${c.question}\nA: ${c.answer}\n`
    ).join('\n');
    const content = `STUDY FLASHCARDS\nTopic: ${topic}\nGenerated for: ${myProfile?.full_name || 'Student'}\n${'='.repeat(40)}\n\n${lines}`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flashcards-${topic.replace(/\s+/g, '-').toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-accent/30 rounded-xl p-4 space-y-3">
        <p className="text-sm font-medium text-foreground">Generate Study Flashcards</p>
        <Input
          placeholder="Topic e.g. Photosynthesis, Algebra, French Revolution…"
          value={topic}
          onChange={e => setTopic(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && generate()}
        />
        <div className="flex gap-2 items-center">
          <Select
            value={String(count)}
            onValueChange={(v) => setCount(Number(v))}
          >
            <SelectTrigger className="w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[5, 10, 15, 20].map(n => <SelectItem key={n} value={String(n)}>{n} cards</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={generate} disabled={!topic.trim() || loading} className="flex-1">
            {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating…</> : <><BookOpen className="w-4 h-4 mr-2" />Generate</>}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {cards.length > 0 && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-foreground">{cards.length} cards — tap to flip</p>
            <Button variant="outline" size="sm" onClick={downloadCards}>
              <Download className="w-4 h-4 mr-1" /> Save to Phone
            </Button>
          </div>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
            {cards.map((card, i) => <FlashcardItem key={i} card={card} index={i} />)}
          </div>
        </>
      )}
    </div>
  );
}

/* ─── Note Summarizer Tab ───────────────────────────────────── */
function NoteSummarizerTab() {
  const [file, setFile] = useState(null);
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const MAX_SIZE = 5 * 1024 * 1024; // 5 MB

  const handleFile = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf') {
      setError('Only PDF files are accepted.');
      return;
    }
    if (f.size > MAX_SIZE) {
      setError('File is too large. Maximum allowed size is 5 MB.');
      return;
    }
    setError('');
    setFile(f);
    setSummary('');
  };

  const summarize = async () => {
    if (!file) return;
    setLoading(true);
    setError('');
    setSummary('');
    try {
      const pdfBase64 = await fileToBase64(file);
      const result = await apiFetch('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `You are a helpful study assistant. Read the attached PDF notes and produce a clear, simplified summary.

Structure your response as:
1. **Key Topics Covered** (bullet list)
2. **Summary** (simplified explanation, 150-300 words, easy to understand)
3. **Important Points to Remember** (bullet list of key facts the student MUST know)
4. **Quick Review Questions** (3-5 simple questions to test understanding)

Keep the language simple and student-friendly.`,
          pdfBase64,
        }),
      });

      const summaryText = result?.text || '';
      if (!summaryText) {
        setError('Could not summarize the note. Please try again.');
      } else {
        setSummary(summaryText);
      }
    } catch (err) {
      setError(err?.message || 'Could not summarize the note. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const downloadSummary = () => {
    const blob = new Blob([summary], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `summary-${file?.name?.replace('.pdf', '') || 'note'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-accent/30 rounded-xl p-4 space-y-3">
        <p className="text-sm font-medium text-foreground">Upload Your Notes (PDF only, max 5 MB)</p>
        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-border rounded-xl p-6 flex flex-col items-center gap-2 cursor-pointer hover:border-primary/50 hover:bg-accent/20 transition-all"
        >
          <Upload className="w-8 h-8 text-muted-foreground" />
          {file ? (
            <p className="text-sm font-medium text-foreground">{file.name} <span className="text-muted-foreground">({(file.size / 1024).toFixed(1)} KB)</span></p>
          ) : (
            <p className="text-sm text-muted-foreground">Click to upload PDF notes</p>
          )}
          <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={handleFile} />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={summarize} disabled={!file || loading} className="w-full">
          {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Summarizing…</> : <><FileText className="w-4 h-4 mr-2" />Summarize Notes</>}
        </Button>
      </div>

      {summary && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-foreground">Summary</p>
            <Button variant="outline" size="sm" onClick={downloadSummary}>
              <Download className="w-4 h-4 mr-1" /> Save
            </Button>
          </div>
          <div className="bg-card border border-border rounded-xl p-4 max-h-[55vh] overflow-y-auto">
            <ReactMarkdown
              className="prose prose-sm max-w-none text-foreground"
              components={{
                p: ({ children }) => <p className="my-1 text-sm leading-relaxed">{children}</p>,
                ul: ({ children }) => <ul className="my-1 ml-4 list-disc text-sm">{children}</ul>,
                ol: ({ children }) => <ol className="my-1 ml-4 list-decimal text-sm">{children}</ol>,
                li: ({ children }) => <li className="my-0.5">{children}</li>,
                strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
                h3: ({ children }) => <h3 className="font-semibold mt-3 mb-1 text-base">{children}</h3>,
              }}
            >
              {summary}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Main Component ────────────────────────────────────────── */
export default function AcademicCoach() {
  const { currentUser } = useSchoolAuth();
  const [activeTab, setActiveTab] = useState('chat');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [chatRecord, setChatRecord] = useState(null);
  const [initialized, setInitialized] = useState(false);
  const bottomRef = useRef(null);

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [], isLoading: studentsLoading } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
    staleTime: 300000,
  });
  const myProfile = myProfileArr?.[0] || null;

  // Load ONLY the current student's scores (not all school scores).
  const { data: scores = [], isLoading: scoresLoading } = useQuery({
    queryKey: ['scores', 'me', myProfile?.id],
    queryFn: () => myProfile?.id ? base44.entities.Score.filter({ student_id: myProfile.id }, '-created_date', 500) : [],
    enabled: !!myProfile?.id,
    staleTime: 300000,
  });

  const { data: subjects = [], isLoading: subjectsLoading } = useQuery({
    queryKey: ['subjects'],
    queryFn: () => base44.entities.Subject.list('name', 200),
    staleTime: 300000,
  });

  const isDataLoading = studentsLoading || scoresLoading || subjectsLoading;

  const buildSystemPrompt = () => {
    if (!myProfile) return null;
    const myScores = scores.filter(s => s.student_id === myProfile.id);
    const subjectMap = {};
    subjects.forEach(s => { subjectMap[s.id] = s.name; });
    const scoresSummary = myScores.map(s => {
      const subjectName = subjectMap[s.subject_id] || 'Unknown Subject';
      return `${subjectName} (${s.term} ${s.session}): CA1=${s.test1 ?? '-'}, CA2=${s.test2 ?? '-'}, Assignment=${s.assignment ?? '-'}, Exam=${s.exam ?? '-'}, Total=${s.total ?? '-'}, Grade=${s.grade ?? '-'}`;
    }).join('\n');
    return `You are a friendly and encouraging AI Academic Coach for a Nigerian school management system.
Student: ${myProfile.full_name}
Admission Number: ${myProfile.admission_number}
Academic Records:
${scoresSummary || 'No scores recorded yet.'}
Your role:
- Analyze the student's scores and identify weak areas
- Provide specific, actionable improvement tips per subject
- Be encouraging, positive, and motivating
- Give study tips tailored to their performance
- Answer any academic questions they have
- Keep responses concise and easy to understand`;
  };

  const persistMessages = async (msgs, record) => {
    if (!record) return;
    await base44.entities.CoachChat.update(record.id, { messages: msgs });
  };

  useEffect(() => {
    if (isDataLoading || initialized || !myProfile) return;
    setInitialized(true);
    async function loadChat() {
      try {
        const existing = await base44.entities.CoachChat.filter({ student_id: myProfile.id });
        if (existing && existing.length > 0 && existing[0].messages?.length > 0) {
          setChatRecord(existing[0]);
          setMessages(existing[0].messages);
          return;
        }
        const record = existing?.length > 0
          ? existing[0]
          : await base44.entities.CoachChat.create({ student_id: myProfile.id, messages: [] });
        setChatRecord(record);
        const systemPrompt = buildSystemPrompt();
        setLoading(true);
        try {
          const response = await apiFetch('/api/ai/generate', {
            method: 'POST',
            body: JSON.stringify({
              systemInstruction: systemPrompt || undefined,
              prompt: `Greet ${myProfile?.full_name || 'the student'} by name, briefly mention you can see their academic records, and ask what they'd like help with today. Keep it short and friendly.`,
            }),
          });
          const initialMsgs = [{ role: 'assistant', content: response?.text || `Hello ${myProfile?.full_name || 'Student'}! What subject would you like help with today?` }];
          setMessages(initialMsgs);
          await base44.entities.CoachChat.update(record.id, { messages: initialMsgs });
        } catch (aiErr) {
          setMessages([{
            role: 'assistant',
            content: aiErr?.code === 'GEMINI_NOT_CONFIGURED'
              ? `Hello ${myProfile?.full_name || 'Student'}! AI tutoring needs a server-side Gemini API key configured in Settings > Secrets.`
              : (aiErr?.message || 'Unable to connect to the AI Academic Coach right now. Please try again later.'),
          }]);
        }
      } catch {
        setMessages([{
          role: 'assistant',
          content: 'Unable to load the AI Academic Coach right now. Please try again later.',
        }]);
      } finally {
        setLoading(false);
      }
    }
    loadChat();
  }, [isDataLoading, myProfile?.id]);  

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    const text = input.trim();
    setInput('');
    const newMessages = [...messages, { role: 'user', content: text }];
    setMessages(newMessages);
    setLoading(true);
    try {
      const systemPrompt = buildSystemPrompt();
      const response = await apiFetch('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          systemInstruction: systemPrompt || undefined,
          history: messages.slice(-16),
          prompt: text,
        }),
      });
      const updatedMessages = [...newMessages, { role: 'assistant', content: response?.text || 'No response received.' }];
      setMessages(updatedMessages);
      await persistMessages(updatedMessages, chatRecord);
    } catch (err) {
      setMessages([...newMessages, {
        role: 'assistant',
        content: err?.message || 'Sorry, I could not generate a response right now. Please try again.',
      }]);
    } finally {
      setLoading(false);
    }
  };

  const clearChat = async () => {
    if (!chatRecord) return;
    await base44.entities.CoachChat.update(chatRecord.id, { messages: [] });
    setMessages([]);
    setInitialized(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const tabs = [
    { key: 'chat', label: 'AI Coach', icon: Bot },
    { key: 'flashcards', label: 'Flashcards', icon: BookOpen },
    { key: 'notes', label: 'Note Summary', icon: FileText },
  ];

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      {/* Header */}
      <PageHeader
        title="AI Academic Coach"
        subtitle="Chat, flashcards & note summaries"
        actions={activeTab === 'chat' && messages.length > 0 ? (
          <Button variant="ghost" size="icon" onClick={clearChat} title="Clear chat">
            <Trash2 className="w-4 h-4 text-muted-foreground" />
          </Button>
        ) : null}
      />

      {/* Tabs */}
      <div className="flex gap-1 mb-4 bg-muted rounded-xl p-1 shrink-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition-all ${
              activeTab === t.key ? 'bg-card shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'chat' && (
        <>
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {isDataLoading && (
              <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">
                Loading your academic data…
              </div>
            )}
            {messages.map((msg, i) => <MessageBubble key={i} message={msg} />)}
            {loading && <TypingIndicator />}
            <div ref={bottomRef} />
          </div>
          <div className="mt-4 flex gap-2 items-end shrink-0">
            <Textarea
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask your coach anything… (e.g. How can I improve in Mathematics?)"
              className="resize-none min-h-[44px] max-h-32"
              rows={1}
              disabled={loading || isDataLoading || !initialized}
            />
            <Button onClick={sendMessage} disabled={!input.trim() || loading || isDataLoading} size="icon" className="shrink-0">
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </>
      )}

      {activeTab === 'flashcards' && (
        <div className="flex-1 overflow-y-auto pr-1">
          <FlashcardsTab myProfile={myProfile} />
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="flex-1 overflow-y-auto pr-1">
          <NoteSummarizerTab />
        </div>
      )}
    </div>
  );
}