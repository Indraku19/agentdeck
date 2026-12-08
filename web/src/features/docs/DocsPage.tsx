import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, BookText, Search, X } from "lucide-react";
import { PageHeading } from "../../components/common/ui";
import type { Page } from "../../model";
import { DOC_CATEGORIES, DOC_ENTRIES, filterDocs } from "./docsContent";
import type { DocCategory } from "./docsContent";
import { DOC_GUIDES, GUIDE_CATEGORIES, LEARNING_PATHS, filterGuides } from "./docsGuides";
import type { DocGuideAction, GuideCategory } from "./docsGuides";

type Mode = 'learn' | 'glossary';
function readRoute() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  return { mode: params.get('mode') === 'glossary' ? 'glossary' as const : 'learn' as const, guide: params.get('guide') ?? '', query: params.get('q') ?? '' };
}

export function DocsPage({ onNavigate, onOpenAction }: { onNavigate: (page: Page) => void; onOpenAction?: (action: DocGuideAction) => void }) {
  const initial = readRoute();
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [guideId, setGuideId] = useState(initial.guide);
  const [query, setQuery] = useState(initial.query);
  const [category, setCategory] = useState<GuideCategory>('All');
  const [termCategory, setTermCategory] = useState<DocCategory>('All');
  const readerHeading = useRef<HTMLHeadingElement>(null);
  const guide = DOC_GUIDES.find(item => item.id === guideId);
  const guides = useMemo(() => filterGuides(DOC_GUIDES, query, category), [query, category]);
  const terms = useMemo(() => filterDocs(DOC_ENTRIES, query, termCategory), [query, termCategory]);

  useEffect(() => {
    const sync = () => {
      if (!window.location.hash.startsWith('#/workspace/Docs')) return;
      const route = readRoute(); setMode(route.mode); setGuideId(route.guide); setQuery(route.query);
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { if (guide) readerHeading.current?.focus(); }, [guide]);

  function route(nextMode: Mode, nextGuide = '', nextQuery = '') {
    setMode(nextMode); setGuideId(nextGuide); setQuery(nextQuery);
    const params = new URLSearchParams();
    if (nextMode === 'glossary') params.set('mode', nextMode);
    if (nextGuide) params.set('guide', nextGuide);
    if (nextQuery) params.set('q', nextQuery);
    window.location.hash = '#/workspace/Docs' + (params.size ? '?' + params.toString() : '');
  }
  function openGuide(id: string) { route('learn', id); }
  function openTerm(id: string) {
    setTermCategory('All');
    route('glossary', '', DOC_ENTRIES.find(entry => entry.id === id)?.term ?? id.replaceAll('-', ' '));
  }

  return <div className="content-page docs-page">
    <PageHeading title="Learn AgentDeck" description="Choose a goal, follow a practical guide, or look up a concept." badge={<span className="badge neutral">{DOC_GUIDES.length} guides · {DOC_ENTRIES.length} terms</span>} actions={
      <div className="board-search docs-search"><Search size={13} /><input aria-label="Search documentation" placeholder={mode === 'learn' ? 'Search guides, goals, or workflows…' : 'Search concepts and rules…'} value={query} onChange={event => { setQuery(event.target.value); if (guideId) setGuideId(''); }} />{query && <button className="icon-button" aria-label="Clear documentation search" onClick={() => setQuery('')}><X size={12} /></button>}</div>
    } />
    <div className="docs-tabs" role="tablist" aria-label="Documentation type">
      {(['learn','glossary'] as const).map(item => <button key={item} id={`docs-tab-${item}`} type="button" role="tab" tabIndex={mode === item ? 0 : -1} aria-selected={mode === item} aria-controls={`docs-panel-${item}`} className={`docs-tab ${mode === item ? 'active' : ''}`} onClick={() => route(item)} onKeyDown={event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'learn' : event.key === 'End' ? 'glossary' : item === 'learn' ? 'glossary' : 'learn';
        route(next); document.getElementById(`docs-tab-${next}`)?.focus();
      }}>{item === 'learn' ? 'Guides & learning paths' : 'Glossary'}</button>)}
    </div>
    <section id={`docs-panel-${mode}`} role="tabpanel" aria-labelledby={`docs-tab-${mode}`} className="docs-panel">
      {mode === 'learn' ? guide ? <article className="docs-reader">
        <button className="button subtle sm" onClick={() => route('learn')}><ArrowLeft size={14} /> All guides</button>
        <header><span className="studio-eyebrow">{guide.category} · {guide.level}</span><h1 ref={readerHeading} tabIndex={-1}>{guide.title}</h1><p>{guide.summary}</p></header>
        <div className="docs-reader-intro"><section><h2>What you’ll learn</h2><ul>{guide.learn.map(text => <li key={text}>{text}</li>)}</ul></section><section><h2>Before you start</h2><ul>{guide.prerequisites.map(text => <li key={text}>{text}</li>)}</ul></section></div>
        <div className="docs-reader-layout"><nav aria-label="Guide steps" className="docs-reader-toc"><strong>In this guide</strong>{guide.steps.map((step,index) => <button key={step.title} onClick={() => document.getElementById(`guide-${guide.id}-${index}`)?.scrollIntoView({block:'start'})}>{index + 1}. {step.title}</button>)}</nav><div className="docs-reader-body">
          {guide.steps.map((step,index) => <section key={step.title} id={`guide-${guide.id}-${index}`}><h2><span>{index + 1}.</span> {step.title}</h2><p>{step.body}</p></section>)}
          <section className="docs-example"><strong>Example</strong><p>{guide.example}</p></section>
          <section><h2>You should see</h2><p>{guide.outcome}</p></section>
          <section><h2>Common pitfalls</h2><ul>{guide.pitfalls.map(text => <li key={text}>{text}</li>)}</ul></section>
          <div className="docs-card-links">{guide.actions.map(action => <button className="button subtle sm" key={action.label} onClick={() => onOpenAction ? onOpenAction(action) : onNavigate(action.page)}>{action.label}<ArrowUpRight size={13} /></button>)}</div>
          <section><h2>Related concepts</h2><div className="docs-card-links">{guide.relatedTerms.map(term => <button className="docs-tab" key={term} onClick={() => openTerm(term)}>{DOC_ENTRIES.find(entry => entry.id === term)?.term ?? term.replaceAll('-', ' ')}</button>)}</div></section>
          <section><h2>Read next</h2><div className="docs-next">{guide.next.map(id => DOC_GUIDES.find(item => item.id === id)).filter(item => item !== undefined).map(item => <button key={item.id} className="button subtle" onClick={() => openGuide(item.id)}>{item.title}<ArrowUpRight size={14} /></button>)}</div></section>
        </div></div>
      </article> : <>
        {!query && category === 'All' && <section className="docs-path-section"><h2>What do you want to do?</h2><p>Start with a learning path. Each one suggests a useful reading order.</p><div className="docs-path-grid">{LEARNING_PATHS.map(path => <article className="docs-card docs-path" key={path.id}><h3>{path.title}</h3><p>{path.goal}</p><ol>{path.guides.map(id => DOC_GUIDES.find(item => item.id === id)).filter(item => item !== undefined).map(item => <li key={item.id}><button onClick={() => openGuide(item.id)}>{item.title}</button></li>)}</ol></article>)}</div></section>}
        <section><div className="docs-section-heading"><h2>Browse guides</h2><span>{guides.length} guides</span></div><div className="docs-tabs" role="group" aria-label="Guide categories">{GUIDE_CATEGORIES.map(item => <button className={`docs-tab ${category === item ? 'active' : ''}`} key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item} <span>({item === 'All' ? DOC_GUIDES.length : DOC_GUIDES.filter(g => g.category === item).length})</span></button>)}</div></section>
        {!guides.length ? <Empty onReset={() => {setQuery('');setCategory('All');}} /> : <div className="docs-grid">{guides.map(item => <article className="docs-card" key={item.id}><span className="studio-eyebrow">{item.category} · {item.level}</span><h2>{item.title}</h2><p className="docs-card-body">{item.summary}</p><ul className="docs-rules">{item.learn.map(text => <li key={text}>{text}</li>)}</ul><div className="docs-guide-footer"><span>{item.steps.length} practical steps</span><button className="button subtle sm" onClick={() => openGuide(item.id)}>Read guide<ArrowUpRight size={13} /></button></div></article>)}</div>}
      </> : <>
        <p className="docs-card-body">Quick definitions, examples, and rules. Switch to Guides for step-by-step workflows.</p>
        <div className="docs-tabs" role="group" aria-label="Glossary categories">{DOC_CATEGORIES.map(item => <button key={item} aria-pressed={termCategory === item} className={`docs-tab ${termCategory === item ? 'active' : ''}`} onClick={() => setTermCategory(item)}>{item}</button>)}</div>
        {!terms.length ? <Empty onReset={() => {setQuery('');setTermCategory('All');}} /> : <div className="docs-grid">{terms.map(entry => <article className="docs-card" key={entry.id} id={`doc-${entry.id}`}><div className="docs-card-head"><div><h2>{entry.term}</h2><p className="docs-card-summary">{entry.summary}</p></div><span className="badge neutral">{entry.category}</span></div><p className="docs-card-body">{entry.definition}</p><div className="docs-example"><strong>In AgentDeck</strong><p>{entry.example}</p></div>{entry.rules.length > 0 && <ul className="docs-rules">{entry.rules.map(rule => <li key={rule}>{rule}</li>)}</ul>}<div className="docs-card-links">{entry.relatedPages.map(link => <button key={link.label} className="button sm subtle" onClick={() => onNavigate(link.page)}>{link.label}<ArrowUpRight size={13} /></button>)}</div></article>)}</div>}
      </>}
    </section>
  </div>;
}

function Empty({onReset}:{onReset:()=>void}) {
  return <div className="large-empty"><BookText size={28} /><h2>No matching documentation</h2><p>Try a goal such as marketing, team, results, or account.</p><button className="button subtle" onClick={onReset}>Clear search and filters</button></div>;
}
