"use client";
import {Fragment,useEffect,useRef,useState} from 'react';
const heading='Clarity at every step. Without guessing when money clears, where it went, or what’s available.';
const resources=[
{category:'Requirements',title:'What business documents do I need to open an account?',image:'https://assets.21st.dev/42nd/studio/5277dc45a425b6eefa65015fcfda0b038f318caae94fac838a7c8661405aa57d/assets/resource-0.webp',href:'https://www.novo.co/help/what-business-documents-do-i-need-to-open-an-account'},
{category:'Making Payments',title:'How do I send money or make a payment?',image:'https://assets.21st.dev/42nd/studio/5277dc45a425b6eefa65015fcfda0b038f318caae94fac838a7c8661405aa57d/assets/resource-1.webp',href:'https://www.novo.co/help/how-do-i-send-money-or-make-a-payment'},
{category:'Scams and Fraud',title:'How does Novo fight ACH and check fraud?',image:'https://assets.21st.dev/42nd/studio/5277dc45a425b6eefa65015fcfda0b038f318caae94fac838a7c8661405aa57d/assets/resource-2.webp',href:'https://www.novo.co/help/how-does-novo-fight-ach-and-check-fraud'},
{category:'Novo Reserves',title:'What are Novo Reserves?',image:'https://assets.21st.dev/42nd/studio/5277dc45a425b6eefa65015fcfda0b038f318caae94fac838a7c8661405aa57d/assets/resource-3.webp',href:'https://www.novo.co/help/what-are-novo-reserves'}];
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
 return <main><section className="banking-resources" aria-label="Banking resources">
 <div className="container title-strip" ref={strip}>
 <h2 aria-label={heading}>{heading.split(' ').map((word,w)=><Fragment key={w}><span className="word" aria-hidden="true">{[...word].map(c=><span key={index} style={{color:characterColor(progress,index++,count)}}>{c}</span>)}</span>{w<heading.split(' ').length-1?' ':''}</Fragment>)}</h2>
 <div className="cta"><a href="https://www.novo.co/help" className="resource-button"><span className="label-viewport"><span className="label-track"><span>View all resources</span><span aria-hidden="true">View all resources</span></span></span></a></div>
 </div>
 <div className="container cards-wrap"><div className="cards-grid">{resources.map(r=><a className="resource-card" href={r.href} key={r.title}><div className="card-image"><img src={r.image} alt=""/><span className="pill desktop-pill">{r.category}</span></div><div className="card-content"><h3>{r.title}</h3><span className="pill mobile-pill">{r.category}</span></div></a>)}</div></div>
 </section></main>;
}
