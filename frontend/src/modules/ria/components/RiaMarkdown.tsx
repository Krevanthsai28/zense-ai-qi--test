"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders markdown content from RIA assistant responses.
 * Styled to fit within chat bubbles with compact typography.
 */
export function RiaMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        // Headings
        h1: ({ children }) => <h3 className="text-sm font-bold mt-2 mb-1">{children}</h3>,
        h2: ({ children }) => <h3 className="text-sm font-bold mt-2 mb-1">{children}</h3>,
        h3: ({ children }) => <h4 className="text-sm font-semibold mt-1.5 mb-0.5">{children}</h4>,
        h4: ({ children }) => <h4 className="text-sm font-semibold mt-1 mb-0.5">{children}</h4>,
        // Paragraphs
        p: ({ children }) => <p className="text-sm leading-relaxed mb-1 last:mb-0">{children}</p>,
        // Lists
        ul: ({ children }) => <ul className="text-sm list-disc pl-4 mb-1 space-y-0.5">{children}</ul>,
        ol: ({ children }) => <ol className="text-sm list-decimal pl-4 mb-1 space-y-0.5">{children}</ol>,
        li: ({ children }) => <li className="text-sm leading-relaxed">{children}</li>,
        // Inline
        strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        code: ({ children, className }) => {
          // Block code vs inline
          if (className) {
            return (
              <pre className="bg-black/10 dark:bg-white/10 rounded-md p-2 my-1 overflow-x-auto">
                <code className="text-xs font-mono">{children}</code>
              </pre>
            );
          }
          return <code className="bg-black/10 dark:bg-white/10 rounded px-1 py-0.5 text-xs font-mono">{children}</code>;
        },
        pre: ({ children }) => <>{children}</>,
        // Links
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:opacity-80">
            {children}
          </a>
        ),
        // Tables
        table: ({ children }) => (
          <div className="overflow-x-auto my-1">
            <table className="text-xs border-collapse w-full">{children}</table>
          </div>
        ),
        th: ({ children }) => <th className="border border-border px-2 py-1 bg-muted font-semibold text-left">{children}</th>,
        td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
        // Horizontal rule
        hr: () => <hr className="my-2 border-border" />,
        // Blockquote
        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-border pl-2 my-1 text-muted-foreground italic">{children}</blockquote>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
