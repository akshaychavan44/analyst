"use client";
import {useEffect, useRef} from 'react';

const cornerPaths = [
  'M0 11.111c0 .491.398.889.889.889H10a2 2 0 0 0 2-2V.889A.89.89 0 0 0 11.111 0C4.975 0 0 4.975 0 11.111',
  'M0 10a2 2 0 0 0 2 2h9.111c.491 0 .889-.398.889-.889C12 4.975 7.025 0 .889 0A.89.89 0 0 0 0 .889z',
  'M0 .889C0 7.025 4.975 12 11.111 12c.491 0 .889-.398.889-.889V2a2 2 0 0 0-2-2H.889A.89.89 0 0 0 0 .889',
  'M0 11.111c0 .491.398.889.889.889C7.025 12 12 7.025 12 .889A.89.89 0 0 0 11.111 0H2a2 2 0 0 0-2 2z'
];
function Corners({bottom=false}) { return <div className="corners">{cornerPaths.slice(bottom?2:0,bottom?4:2).map(d=><svg key={d} viewBox="0 0 12 12" aria-hidden="true"><path d={d}/></svg>)}</div> }
export default function App(){
  const title=useRef(null);
  useEffect(()=>{
    let active=true;
    const update=()=>{
      if(!active||!title.current)return;
      const el=title.current;
      // Undo the current scale to measure the heading's natural top edge.
      const bounds=el.getBoundingClientRect();
      const top=bounds.top-(el.offsetHeight-bounds.height)/2;
      const progress=Math.max(0,Math.min(1,(innerHeight-top-el.offsetHeight*.0875)/(innerHeight*.2)));
      const eased=1-(1-progress)**2;
      el.style.transform=`scale(${.825+.175*eased})`;
      el.style.opacity=eased;
      el.setAttribute('aria-hidden',progress<=.15?'true':'false');
    };
    document.fonts.ready.then(update);
    addEventListener('scroll',update,{passive:true});addEventListener('resize',update);
    return ()=>{active=false;removeEventListener('scroll',update);removeEventListener('resize',update)};
  },[]);
  return <main><section className="closing-cta" aria-label="CTA breaker">
    <Corners/>
    <div className="content">
      <h2 ref={title}><p>Banking that</p><p>knows what you're</p><p>up against</p></h2>
      <div className="actions">
        <p className="subtitle">Running a business is hard enough. Your bank should make it easier to get paid, move money, and stay on top of cash.</p>
        <a className="account-button" href="https://onboarding.novo.co/signup" target="_blank" rel="noopener noreferrer"><span className="label-wrapper"><span className="label-viewport"><span className="label-track"><span className="label">Open account</span><span className="label" aria-hidden="true">Open account</span></span></span></span></a>
      </div>
    </div>
    <Corners bottom/>
  </section></main>
}
