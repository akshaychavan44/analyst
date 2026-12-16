"use client";
import React, {useEffect, useRef} from 'react';
import {icons} from '../brand-icons.js';

const cards = [
  {title:'Collect', description:'Bring in Excel, CSV and Google Sheets, and combine files into one table.', image:icons.FileSpreadsheet.soft, href:'/workspace'},
  {title:'Clean', description:'Fix spellings, blanks and duplicates, and see a clear list of what changed.', image:icons.Wand2.soft, href:'/workspace'},
  {title:'Ask', description:'Ask in plain English and get a table, a chart and the SQL behind it.', image:icons.MessageSquareText.soft, href:'/workspace'},
  {title:'Report', description:'Save reports to a live dashboard and email them on a schedule.', image:icons.LayoutDashboard.soft, href:'/dashboard'}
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
  return <h2 ref={ref} aria-label="Everything your MIS work needs">{'Everything your MIS work needs'.split(' ').map((word,i)=><React.Fragment key={word}>{i>0?' ':null}<span className="word" aria-hidden="true">{[...word].map((letter,j)=><span className="letter" key={j}>{letter}</span>)}</span></React.Fragment>)}</h2>;
}

export default function App(){
 return <main><section className="banking-tools" id="features" aria-label="AskSheet features">
   <div className="section-heading container">
     <AnimatedHeading />
     <div className="cta"><a className="account-button" href="/workspace"><span className="label-viewport"><span className="label-track"><span>Get started</span><span aria-hidden="true">Get started</span></span></span></a></div>
   </div>
   <div className="cards-wrap container"><div className="cards-grid">{cards.map(card=><a className="card-link" key={card.title} href={card.href}><article className="card"><div className="card-image"><img src={card.image} alt="" /></div><div className="card-content"><h3>{card.title}<span className="chevron" aria-hidden="true">›</span></h3><p>{card.description}</p></div></article></a>)}</div></div>
 </section></main>
}
