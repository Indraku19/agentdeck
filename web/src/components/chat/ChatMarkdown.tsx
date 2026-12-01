import { Fragment, useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { parseMarkdown } from "../../lib/markdown";
import type { MdBlock, MdInline, MdListBlock } from "../../lib/markdown";

function CodeBlock({ lang, content }: { lang: string; content: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  if (lang === "agentdeck") {
    return (
      <details className="md-details">
        <summary>Board instructions</summary>
        <pre className="md-pre">
          <code>{content}</code>
        </pre>
      </details>
    );
  }
  return (
    <div className="md-pre-wrap">
      <div className="md-pre-head">
        <span className="md-pre-lang">{lang || "code"}</span>
        <button
          type="button"
          className="md-pre-copy"
          onClick={() => void handleCopy()}
          aria-label="Copy code block"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="md-pre">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function renderInlines(nodes: MdInline[]) {
  return nodes.map((node, idx) => {
    switch (node.type) {
      case "text":
        return <Fragment key={idx}>{node.value}</Fragment>;
      case "break":
        return <br key={idx} />;
      case "strong":
        return (
          <strong key={idx} className="md-strong">
            {renderInlines(node.children)}
          </strong>
        );
      case "em":
        return (
          <em key={idx} className="md-em">
            {renderInlines(node.children)}
          </em>
        );
      case "del":
        return (
          <del key={idx} className="md-del">
            {renderInlines(node.children)}
          </del>
        );
      case "code":
        return (
          <code key={idx} className="md-inline-code">
            {node.value}
          </code>
        );
      case "mention":
        return (
          <span key={idx} className="room-mention-chip">
            {node.value}
          </span>
        );
      case "link":
        return (
          <a
            key={idx}
            className="md-link"
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {renderInlines(node.label)}
          </a>
        );
    }
  });
}

function renderList(block: MdListBlock, key: number) {
  const ListTag = block.ordered ? "ol" : "ul";
  return (
    <ListTag
      key={key}
      className={`md-list ${block.ordered ? "is-ordered" : ""}`}
      start={block.ordered && block.start !== 1 ? block.start : undefined}
    >
      {block.items.map((item, idx) => (
        <li key={idx}>
          <span>{renderInlines(item.children)}</span>
          {item.sublists.map((sub, subIdx) => renderList(sub, subIdx))}
        </li>
      ))}
    </ListTag>
  );
}

function renderBlocks(blocks: MdBlock[]) {
  return blocks.map((block, idx) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={idx} className="md-p">
            {renderInlines(block.children)}
          </p>
        );
      case "heading": {
        const clamped = Math.min(block.level, 4) as 1 | 2 | 3 | 4;
        const Tag = (`h${clamped}`) as "h1" | "h2" | "h3" | "h4";
        return (
          <Tag key={idx} className={`md-heading md-h${clamped}`}>
            {renderInlines(block.children)}
          </Tag>
        );
      }
      case "code":
        return <CodeBlock key={idx} lang={block.lang} content={block.content} />;
      case "blockquote":
        return (
          <blockquote key={idx} className="md-blockquote">
            {renderBlocks(block.blocks)}
          </blockquote>
        );
      case "list":
        return renderList(block, idx);
      case "table":
        return (
          <div key={idx} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {block.headers.map((cell, cIdx) => (
                    <th
                      key={cIdx}
                      style={
                        block.alignments[cIdx]
                          ? { textAlign: block.alignments[cIdx]! }
                          : undefined
                      }
                    >
                      {renderInlines(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        style={
                          block.alignments[cIdx]
                            ? { textAlign: block.alignments[cIdx]! }
                            : undefined
                        }
                      >
                        {renderInlines(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "hr":
        return <hr key={idx} className="md-hr" />;
    }
  });
}

export function ChatMarkdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className="md-content">{renderBlocks(blocks)}</div>;
}
