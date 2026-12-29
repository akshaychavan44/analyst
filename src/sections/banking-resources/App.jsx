"use client";
import {Fragment,useEffect,useRef,useState} from 'react';
import {icons} from '../brand-icons.js';
const heading='Clarity at every step. Without guessing where a number came from, what changed, or what’s right.';
const resources=[
{category:'Privacy',title:'Who sees my files? They are private to your account. Only column names, a few sample rows, and results you ask it to explain reach the AI.',image:icons.ShieldCheck.soft,href:'/workspace'},
{category:'Getting started',title:'What can I upload? Excel, CSV files and Google Sheet links.',image:icons.FileSpreadsheet.soft,href:'/workspace'},
{category:'Asking questions',title:'Do I need SQL or formulas? No, just ask in plain English.',image:icons.Code.soft,href:'/workspace'},
{category:'Cost',title:'What does it cost? It is free to start, with no card needed.',image:icons.Sparkles.soft,href:'/workspace'}];
const colors=[[219,219,216],[192,194,248],[61,68,227],[38,30,130],[0,0,0]];
function characterColor(progress,index,count){
 const time=progress*(2+(count-1)*.3);
 const local=Math.max(0,Math.min(1,(time-index*.3)/2));
 const step=local*4,segment=Math.min(3,Math.floor(step));
 const fraction=1-Math.pow(1-(step-segment),2);
 return `rgb(${colors[segment].map((v,i)=>Math.round(v+(colors[segment+1][i]-v)*fraction)).join(',')})`;
}
export default function App(){
 const strip=useRef(null);const [progress,setProgress]=useState(0);
 useEffect(()=>{let frame;const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const r=strip.current.getBoundingClientRect();setProgress(Math.max(0,Math.min(1,(innerHeight*.7-r.top)/(r.height+innerHeight*.25))));});};document.fonts.ready.then(update);update();addEventListener('scroll',update,{passive:true});addEventListener('resize',update);return()=>{cancelAnimationFrame(frame);removeEventListener('scroll',update);removeEventListener('resize',update);};},[]);
 let index=0;const count=heading.replaceAll(' ','').length;
 return <main><section className="banking-resources" id="resources" aria-label="Common questions">
 <div className="container title-strip" ref={strip}>
 <h2 aria-label={heading}>{heading.split(' ').map((word,w)=><Fragment key={w}><span className="word" aria-hidden="true">{[...word].map(c=><span key={index} style={{color:characterColor(progress,index++,count)}}>{c}</span>)}</span>{w<heading.split(' ').length-1?' ':''}</Fragment>)}</h2>
 <div className="cta"><a href="/workspace" className="resource-button"><span className="label-viewport"><span className="label-track"><span>Start for free</span><span aria-hidden="true">Start for free</span></span></span></a></div>
 </div>
 <div className="container cards-wrap"><div className="cards-grid">{resources.map(r=><a className="resource-card" href={r.href} key={r.title}><div className="card-image"><img src={r.image} alt=""/><span className="pill desktop-pill">{r.category}</span></div><div className="card-content"><h3>{r.title}</h3><span className="pill mobile-pill">{r.category}</span></div></a>)}</div></div>
 </section></main>;
}
