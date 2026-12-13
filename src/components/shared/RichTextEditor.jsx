import React, { useEffect, useRef } from 'react';
import { Bold, Italic, Underline, List, ListOrdered, Heading2, Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sanitizeHtml } from '@/lib/htmlUtils';

/**
 * XSS-safe rich text editor replacing react-quill/quill.
 * Uses a lightweight contentEditable surface with DOMPurify sanitization
 * on both input emission and external prop synchronization.
 */
export default function RichTextEditor({
  value = '',
  onChange,
  placeholder = 'Write formatted note content...',
  minHeight = 140,
}) {
  const editorRef = useRef(null);
  const lastEmittedRef = useRef('');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const clean = sanitizeHtml(value || '');
    if (clean !== lastEmittedRef.current && el.innerHTML !== clean) {
      el.innerHTML = clean;
      lastEmittedRef.current = clean;
    }
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el || !onChange) return;
    const clean = sanitizeHtml(el.innerHTML);
    lastEmittedRef.current = clean;
    onChange(clean);
  };

  const applyCommand = (command, arg = null) => {
    if (typeof document === 'undefined') return;
    editorRef.current?.focus();
    try {
      document.execCommand(command, false, arg);
      emitChange();
    } catch {
      // Ignore unsupported execCommand in headless environments
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const html = e.clipboardData?.getData('text/html');
    const text = e.clipboardData?.getData('text/plain') || '';
    const safeFragment = html ? sanitizeHtml(html) : text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    try {
      document.execCommand('insertHTML', false, safeFragment);
    } catch {
      if (editorRef.current) {
        editorRef.current.textContent = (editorRef.current.textContent || '') + text;
      }
    }
    emitChange();
  };

  const toolbar = [
    { icon: Bold, label: 'Bold', cmd: () => applyCommand('bold') },
    { icon: Italic, label: 'Italic', cmd: () => applyCommand('italic') },
    { icon: Underline, label: 'Underline', cmd: () => applyCommand('underline') },
    { icon: Heading2, label: 'Heading', cmd: () => applyCommand('formatBlock', '<h3>') },
    { icon: List, label: 'Bullet list', cmd: () => applyCommand('insertUnorderedList') },
    { icon: ListOrdered, label: 'Numbered list', cmd: () => applyCommand('insertOrderedList') },
    { icon: Eraser, label: 'Clear formatting', cmd: () => applyCommand('removeFormat') },
  ];

  return (
    <div className="rounded-lg border border-input bg-background overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 px-2 py-1.5">
        {toolbar.map((item) => (
          <Button
            key={item.label}
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title={item.label}
            aria-label={item.label}
            onMouseDown={(e) => {
              e.preventDefault();
              item.cmd();
            }}
          >
            <item.icon className="w-3.5 h-3.5" />
          </Button>
        ))}
      </div>
      <div
        ref={editorRef}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        data-placeholder={placeholder}
        onInput={emitChange}
        onBlur={emitChange}
        onPaste={handlePaste}
        style={{ minHeight: `${minHeight}px` }}
        className="p-3 text-sm text-foreground focus:outline-none prose prose-sm max-w-none empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground"
      />
    </div>
  );
}
