"use client";
import {useEffect, useState} from 'react';
import {icons} from '../brand-icons.js';

const corners=["M0 11.111c0 .491.398.889.889.889H10a2 2 0 0 0 2-2V.889A.89.89 0 0 0 11.111 0C4.975 0 0 4.975 0 11.111","M0 10a2 2 0 0 0 2 2h9.111c.491 0 .889-.398.889-.889C12 4.975 7.025 0 .889 0A.89.89 0 0 0 0 .889z","M0 .889C0 7.025 4.975 12 11.111 12c.491 0 .889-.398.889-.889V2a2 2 0 0 0-2-2H.889A.89.89 0 0 0 0 .889","M0 11.111c0 .491.398.889.889.889C7.025 12 12 7.025 12 .889A.89.89 0 0 0 11.111 0H2a2 2 0 0 0-2 2z"];
function Star(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#3d44e3" d="M11.765 0C12.178 6.628 17.482 11.887 24 11.998v.004c-6.52.111-11.822 5.37-12.235 11.998C11.361 17.53 6.303 12.368 0 12.02v-.037C6.303 11.634 11.363 6.47 11.765.003z"/></svg>}
function Arrow(){return <svg viewBox="0 0 24 24"><path d="m17.059 9.998-5.061 5.06-5.06-5.06 1.06-1.06 4 4 4-4z"/></svg>}
function Photo({src,hidden=false}){return <span className={'photo'+(hidden?' hidden-photo':'')}><img src={src} alt=""/></span>}
export default function App(){
 const [ready,setReady]=useState(false);
 useEffect(()=>{document.fonts.ready.then(()=>setReady(true))},[]);
 const scrollDown=()=>{const next=document.querySelector('.how-to-put-novo-to-work-root');const head=document.querySelector('.site-navigation-and-banking-root header');window.scrollTo({top:next?next.getBoundingClientRect().top+window.scrollY-(head?head.offsetHeight:0):window.innerHeight,behavior:'smooth'})};
 return <main><section className={'hero '+(ready?'ready':'')} aria-labelledby="hero-title">
 <div className="corners" aria-hidden="true">{corners.map((d,i)=><svg key={i} className={'corner c'+i} viewBox="0 0 12 12"><path d={d}/></svg>)}</div>
 <div className="content">
 <div className="ticker" aria-label="Excel, Google Sheets, SQL, dashboards and scheduled reports"><div className="marquee" aria-hidden="true">{[0,1].map(n=><div className="ticker-group" key={n}>{[0,1].map(i=><span className="ticker-pair" key={i}>{['Excel','Google Sheets','Plain-English questions','Dashboards','Scheduled reports'].map(t=><span key={t}>{t}<Star/></span>)}</span>)}</div>)}</div></div>
 <h1 id="hero-title" className="title desktop"><span className="line"><Photo src={icons.Sparkles.tile} hidden/>ANSWERS BUILT</span><span className="line">FOR<strong>EVERYDAY</strong><Photo src={icons.FileSpreadsheet.tile}/><b className="empty"/></span><span className="line"><Photo src={icons.ChartColumn.tile}/>MIS WORK</span></h1>
 <div className="title mobile" aria-hidden="true"><span className="line"><Photo src={icons.Sparkles.tile} hidden/>ANSWERS</span><span className="line">BUILT FOR<Photo src={icons.FileSpreadsheet.tile}/></span><span className="line"><strong>EVERYDAY</strong></span><span className="line"><Photo src={icons.ChartColumn.tile}/>MIS WORK</span></div>
 <p className="subtitle">Upload Excel or Google Sheets, ask questions in plain English, and get clean tables, charts and scheduled reports—no formulas or SQL needed.</p>
 <div className="actions"><a className="account" href="/workspace"><span className="label-window"><span className="label-track"><span>Get started free</span><span aria-hidden="true">Get started free</span></span></span></a><button className="scroll" onClick={scrollDown} aria-label="Scroll down"><span className="arrow-window"><span className="arrow-track"><Arrow/><Arrow/></span></span></button></div>
 </div>
 </section><div className="scroll-destination" aria-label="End of hero"><button onClick={()=>window.scrollTo({top:0,behavior:'smooth'})} aria-label="Return to top">↑</button></div></main>
}
