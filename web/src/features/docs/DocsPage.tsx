import { useMemo, useState } from "react";
import { ArrowUpRight, BookText, Search, X } from "lucide-react";
import { PageHeading } from "../../components/common/ui";
import type { Page } from "../../model";
import { DOC_CATEGORIES, DOC_ENTRIES, filterDocs } from "./docsContent";
import type { DocCategory } from "./docsContent";

export function DocsPage({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<DocCategory>("All");

  const visible = useMemo(() => filterDocs(DOC_ENTRIES, query, category), [query, category]);

  return (
    <div className="content-page docs-page">
      <PageHeading
        title="Docs"
        description="Local reference for AgentDeck concepts, guardrails, and cross-functional workflows."
        badge={<span className="badge neutral">{visible.length} topics</span>}
        actions={
          <div className="board-search docs-search">
            <Search size={13} />
            <input
              aria-label="Search documentation"
              placeholder="Search terms, examples, or rules…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="icon-button"
                onClick={() => setQuery("")}
                aria-label="Clear documentation search"
              >
                <X size={12} />
              </button>
            )}
          </div>
        }
      />

      <div className="docs-tabs" role="tablist" aria-label="Documentation categories">
        {DOC_CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={category === item}
            className={`docs-tab ${category === item ? "active" : ""}`}
            onClick={() => setCategory(item)}
          >
            {item}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="large-empty">
          <BookText size={28} />
          <h2>No matching documentation</h2>
          <p>Try a different keyword such as room, checkpoint, artifact, or worktree.</p>
        </div>
      ) : (
        <div className="docs-grid">
          {visible.map((entry) => (
            <article className="docs-card" key={entry.id} id={`doc-${entry.id}`}>
              <div className="docs-card-head">
                <div>
                  <h2>{entry.term}</h2>
                  <p className="docs-card-summary">{entry.summary}</p>
                </div>
                <span className="badge neutral">{entry.category}</span>
              </div>

              <p className="docs-card-body">{entry.definition}</p>

              <div className="docs-example">
                <strong>In AgentDeck</strong>
                <p>{entry.example}</p>
              </div>

              {entry.rules.length > 0 && (
                <ul className="docs-rules">
                  {entry.rules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              )}

              <div className="docs-card-links">
                {entry.relatedPages.map((link) => (
                  <button
                    key={`${entry.id}-${link.page}-${link.label}`}
                    type="button"
                    className="button sm subtle"
                    onClick={() => onNavigate(link.page)}
                  >
                    <span>{link.label}</span>
                    <ArrowUpRight size={13} />
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
