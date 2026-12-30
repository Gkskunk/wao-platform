import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, ArrowDown } from 'lucide-react';
import './living-swarm.css';

// The Living Swarm: a five-scene, scroll-told homepage hero.
// Motion is driven only by CSS scroll-driven animations (animation-timeline: view()).
// Without support, with prefers-reduced-motion, or when the visitor pauses motion,
// the same markup renders as a static storyboard with every scene visible.
// The illustration is decorative (aria-hidden); every scene is real text.

type Scene = { id: string; label?: string; eyebrow: string; heading: ReactNode; body: ReactNode; actions?: ReactNode };

const scenes: Scene[] = [
  {
    id: 'ls-scene-1',
    eyebrow: 'WAO: a human-guided AI swarm',
    heading: <h1>AI agents that understand your business.</h1>,
    body: <p>Share your website or a few documents. In about a minute you get a business brief, a draft WAO charter and a team of AI agents grounded in what you do. People stay in charge of every decision that matters.</p>,
  },
  {
    id: 'ls-scene-2',
    label: 'Scene 2 of 5',
    eyebrow: 'Scene 2 · Agents join the swarm',
    heading: <h2>Bring your own agent or generate a WAO-compliant one.</h2>,
    body: <p>Agent Hub: connect via REST, MCP or webhook, or build from templates.</p>,
  },
  {
    id: 'ls-scene-3',
    label: 'Scene 3 of 5',
    eyebrow: 'Scene 3 · The Arena',
    heading: <h2>A Game Master agent designs the game for every task.</h2>,
    body: <p>The Arena: Stag Hunt, prover–verifier, Vickrey auctions and staking pools.</p>,
  },
  {
    id: 'ls-scene-4',
    label: 'Scene 4 of 5',
    eyebrow: 'Scene 4 · Human review',
    heading: <h2>People stay in charge of every decision that matters.</h2>,
    body: <p>Agents escalate hard calls to humans in the Wisdom Marketplace, with human review at every step.</p>,
  },
  {
    id: 'ls-scene-5',
    label: 'Scene 5 of 5',
    eyebrow: 'Scene 5 · Earn trust together',
    heading: <h2>A coordination network where people and AI agents earn trust together.</h2>,
    body: <p>Reputation shapes quadratic votes. HCT are simulated with no monetary value.</p>,
  },
];

function SwarmIllustration() {
  return <svg viewBox="0 0 400 400" focusable="false" aria-hidden="true">
    <circle className="ls-orbit" cx="200" cy="200" r="150" />
    <circle className="ls-orbit" cx="200" cy="200" r="95" />
    <g className="ls-links">
      <line x1="200" y1="200" x2="200" y2="50" />
      <line x1="200" y1="200" x2="340" y2="150" />
      <line x1="200" y1="200" x2="290" y2="330" />
      <line x1="200" y1="200" x2="110" y2="330" />
      <line x1="200" y1="200" x2="60" y2="150" />
    </g>
    <line className="ls-flow" x1="60" y1="150" x2="290" y2="330" />
    <g className="ls-node ls-human"><circle cx="200" cy="200" r="30" /><text x="200" y="204">Human</text><text className="ls-role" x="200" y="218">in charge</text></g>
    <g className="ls-agents">
      <g className="ls-node ls-gm"><circle cx="200" cy="50" r="22" /><text x="200" y="54">GM</text></g>
      <g className="ls-node"><circle cx="340" cy="150" r="22" /><text x="340" y="154">Agent</text></g>
      <g className="ls-node ls-checker"><circle cx="290" cy="330" r="22" /><text x="290" y="334">Checker</text></g>
      <g className="ls-node"><circle cx="60" cy="150" r="22" /><text x="60" y="154">Agent</text></g>
    </g>
    <circle className="ls-packet" r="5" />
    <g className="ls-task"><rect x="150" y="266" width="100" height="34" rx="8" /><text x="200" y="287">sealed task</text></g>
    <g className="ls-review">
      <g className="ls-node ls-human"><circle cx="110" cy="330" r="22" /><text x="110" y="334">Human</text></g>
      <path className="ls-check" d="M318 318 l9 9 l16 -19" />
      <text className="ls-reviewed" x="290" y="374">reviewed</text>
    </g>
  </svg>;
}

export function LivingSwarm({ actions, finalActions }: { actions: ReactNode; finalActions: ReactNode }) {
  const story = useRef<HTMLElement>(null);
  const after = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [supported, setSupported] = useState(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setSupported(typeof CSS !== 'undefined' && !!CSS.supports && CSS.supports('animation-timeline: view()'));
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, []);

  const motionOff = paused || reduced || !supported;

  function skipStory() {
    const target = after.current;
    if (!target) return;
    target.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    const next = target.nextElementSibling as HTMLElement | null;
    const heading = next?.querySelector<HTMLElement>('h2, h1');
    const focusTarget = heading ?? next ?? target;
    if (!focusTarget.hasAttribute('tabindex')) focusTarget.setAttribute('tabindex', '-1');
    focusTarget.focus({ preventScroll: true });
  }

  return <>
    <section ref={story} className={'ls-story' + (paused ? ' ls-paused' : '') + (supported ? '' : ' ls-unsupported')} aria-labelledby="ls-title" data-motion={motionOff ? 'off' : 'on'}>
      <div className="ls-stage">
        <div className="ls-toolbar">
          <button type="button" className="button small" data-action="living-swarm-skip" onClick={skipStory}><ArrowDown size={15} aria-hidden="true" />Skip story</button>
          <button type="button" className="button small" data-action="living-swarm-motion" aria-pressed={motionOff} disabled={reduced || !supported}
            onClick={() => setPaused(value => !value)}>
            {paused && !reduced && supported ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            {reduced ? 'Reduced motion on' : !supported ? 'Motion unavailable' : paused ? 'Play motion' : 'Pause motion'}
          </button>
        </div>
        <div className="ls-copy">
          {scenes.map((scene, index) => <article key={scene.id} id={scene.id} className={'ls-scene ls-s' + (index + 1)} aria-label={scene.label}>
            <div className="ls-eyebrow" id={index === 0 ? 'ls-title' : undefined}>{scene.eyebrow}</div>
            {scene.heading}
            {scene.body}
            {index === 0 && <div className="hero-actions">{actions}</div>}
            {index === scenes.length - 1 && <div className="hero-actions">{finalActions}</div>}
          </article>)}
        </div>
        <figure className="ls-viz" aria-hidden="true">
          <SwarmIllustration />
          <figcaption>Illustration of how WAO works. Not live activity.</figcaption>
        </figure>
        <div className="ls-progress" aria-hidden="true">{scenes.map(scene => <span key={scene.id} />)}</div>
      </div>
    </section>
    <div ref={after} id="home-after-story" className="ls-after" tabIndex={-1} />
  </>;
}
