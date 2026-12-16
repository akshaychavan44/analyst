"use client";
import React, {useEffect, useRef} from 'react';

const cards = [
  {title:'Get Paid', description:'Send invoices, accept payments, and know when the money will land.', image:'https://assets.21st.dev/42nd/studio/1785a8a115d933654d3530bd9f4d6a26587dce5234ea6df1ce7852d8b13de3b9/assets/get-paid.png', href:'https://www.novo.co/business-payments/accept-payments-online'},
  {title:'Send and Pay', description:'Pay vendors, contractors, and bills fast, however you need to.', image:'https://assets.21st.dev/42nd/studio/1785a8a115d933654d3530bd9f4d6a26587dce5234ea6df1ce7852d8b13de3b9/assets/send-pay.png', href:'https://www.novo.co/business-payments'},
  {title:'Spend', description:'Use cards, track expenses, and see where every dollar goes.', image:'https://assets.21st.dev/42nd/studio/1785a8a115d933654d3530bd9f4d6a26587dce5234ea6df1ce7852d8b13de3b9/assets/spend.png', href:'https://www.novo.co/business-expenses'},
  {title:'Plan and Protect', description:'Set aside money for taxes and big expenses so nothing catches you off guard.', image:'https://assets.21st.dev/42nd/studio/1785a8a115d933654d3530bd9f4d6a26587dce5234ea6df1ce7852d8b13de3b9/assets/plan-protect.png', href:'https://www.novo.co/business-planning'}
];

function AnimatedHeading(){
  const ref = useRef(null);
  useEffect(()=>{
    const heading=ref.current;
    const letters=[...heading.querySelectorAll('.letter')];
    const stops=[[219,219,216],[192,194,248],[61,68,227],[38,30,130],[0,0,0]];
    let frame;
    const update=()=>{
      const strip=heading.closest('.section-heading');
      const y=strip.getBoundingClientRect().top;
      const progress=Math.max(0,Math.min(1,(innerHeight*.7-y)/(strip.offsetHeight+innerHeight*.25)));
      letters.forEach((el,i)=>{
        const p=Math.max(0,Math.min(1,(progress*(2+(letters.length-1)*.3)-i*.3)/2))*4;
        const n=Math.min(3,Math.floor(p)),raw=p-n;
        const t=raw<.5?2*raw*raw:1-Math.pow(-2*raw+2,2)/2;
        el.style.color=`rgb(${stops[n].map((v,k)=>Math.round(v+(stops[n+1][k]-v)*t)).join(',')})`;
      });
    };
    const onScroll=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(update)};
    update();addEventListener('scroll',onScroll,{passive:true});addEventListener('resize',onScroll);
    return ()=>{cancelAnimationFrame(frame);removeEventListener('scroll',onScroll);removeEventListener('resize',onScroll)};
  },[]);
  return <h2 ref={ref} aria-label="Business banking you deserve">{'Business banking you deserve'.split(' ').map((word,i)=><React.Fragment key={word}>{i>0?' ':null}<span className="word" aria-hidden="true">{[...word].map((letter,j)=><span className="letter" key={j}>{letter}</span>)}</span></React.Fragment>)}</h2>;
}

export default function App(){
 return <main><section className="banking-tools" aria-label="Business banking tools">
   <div className="section-heading container">
     <AnimatedHeading />
     <div className="cta"><a className="account-button" href="https://onboarding.novo.co/signup" target="_blank" rel="noopener noreferrer"><span className="label-viewport"><span className="label-track"><span>Open account</span><span aria-hidden="true">Open account</span></span></span></a></div>
   </div>
   <div className="cards-wrap container"><div className="cards-grid">{cards.map(card=><a className="card-link" key={card.title} href={card.href}><article className="card"><div className="card-image"><img src={card.image} alt="" /></div><div className="card-content"><h3>{card.title}<span className="chevron" aria-hidden="true">›</span></h3><p>{card.description}</p></div></article></a>)}</div></div>
 </section></main>
}
