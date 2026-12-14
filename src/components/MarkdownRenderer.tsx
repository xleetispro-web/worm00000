import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Highlight, themes } from 'prism-react-renderer';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  language: string;
  code: string;
}

const CodeBlock: React.FC<CodeBlockProps> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy
      const area = document.createElement('textarea');
      area.value = code;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const normalizedLang = language.toLowerCase().replace(/^language-/, '') || 'text';

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[#242429] bg-[#0B0B0E]">
      <div className="flex items-center justify-between border-b border-[#242429] bg-[#141417] px-3.5 py-2">
        <span className="font-mono text-xs text-[#A1A1AA]">{normalizedLang}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${normalizedLang} code`}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] hover:bg-[#1A1A1F] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#10B981]" />
              <span className="text-[#10B981]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <Highlight theme={themes.vsDark} code={code.replace(/\n$/, '')} language={normalizedLang}>
        {({ style, tokens, getLineProps, getTokenProps }) => (
          <pre
            style={{ ...style, background: 'transparent' }}
            className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed"
          >
            {tokens.map((line, i) => (
              <div key={i} {...getLineProps({ line })}>
                {line.map((token, key) => (
                  <span key={key} {...getTokenProps({ token })} />
                ))}
              </div>
            ))}
          </pre>
        )}
      </Highlight>
    </div>
  );
};

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  try {
    const parsed = new URL(href, window.location.origin);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

interface MarkdownRendererProps {
  content: string;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  return (
    <div className="space-y-3 text-[15px] leading-[1.65] text-[#FAFAFA] break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-display mt-4 mb-2 text-xl font-semibold text-[#FAFAFA]">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display mt-4 mb-2 text-lg font-semibold text-[#FAFAFA]">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display mt-3 mb-1.5 text-base font-semibold text-[#FAFAFA]">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-[1.65] text-[#FAFAFA]/95">{children}</p>,
          ul: ({ children }) => (
            <ul className="my-2 list-disc space-y-1.5 pl-5 text-[#FAFAFA]/90">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-2 list-decimal space-y-1.5 pl-5 text-[#FAFAFA]/90">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          a: ({ href, children }) =>
            isSafeHref(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#EF4444] underline decoration-[#EF4444]/40 underline-offset-4 hover:decoration-[#EF4444]"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 rounded-md border border-[#242429] bg-[#0E0E11] px-4 py-2.5 text-[#A1A1AA]">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-[#242429]">
              <table className="w-full border-collapse text-left text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-[#242429] bg-[#1A1A1F] px-3 py-2 font-medium text-[#FAFAFA]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-[#242429]/60 px-3 py-2 text-[#FAFAFA]/90">{children}</td>
          ),
          code: ({ className, children }) => {
            const match = /language-([\w-]+)/.exec(className || '');
            const text = String(children ?? '');
            const isBlock = Boolean(match) || text.includes('\n');
            if (isBlock) {
              return <CodeBlock language={match?.[1] || 'text'} code={text} />;
            }
            return (
              <code className="rounded bg-[#1E1E24] px-1.5 py-0.5 font-mono text-[13px] text-[#FAFAFA]">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
