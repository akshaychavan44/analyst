"use client";
import React, {useEffect,useRef,useState} from 'react';
import cards from './cards';

function AnimatedHeading(){
 const heading=useRef(null);
 useEffect(()=>{let raf,start=performance.now();const palette=[[219,219,216],[192,194,247],[125,130,237],[61,68,227],[39,31,133],[20,16,70],[0,0,0]];const tick=now=>{const el=heading.current;const front=54-el.getBoundingClientRect().top/11.9;const entrance=Math.max(0,Math.min(1,(now-start)/1100));el.querySelectorAll('.letter').forEach((letter,i)=>{const t=Math.max(0,Math.min(1,(front+6-i)/6))*entrance;const x=t*6,a=Math.min(5,Math.floor(x)),f=x-a;letter.style.color=`rgb(${palette[a].map((v,j)=>Math.round(v+(palette[a+1][j]-v)*f)).join(',')})`});raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf)},[]);
 return <h2 ref={heading} aria-label="What other independent business owners are saying">{'What other independent business owners are saying'.split(' ').map((word,i)=><React.Fragment key={i}><span className="word" aria-hidden="true">{[...word].map((char,j)=><span className="letter" key={j}>{char}</span>)}</span>{' '}</React.Fragment>)}</h2>
}
export default function App(){
 const track=useRef(null), paused=useRef(false); const [desktop,setDesktop]=useState(window.innerWidth>=769);const [active,setActive]=useState(0);
 useEffect(()=>{const q=matchMedia('(min-width:769px)');const update=()=>setDesktop(q.matches);q.addEventListener('change',update);return()=>q.removeEventListener('change',update)},[]);
 useEffect(()=>{const el=track.current;el.scrollLeft=0;if(!desktop)return;let raf,last=0,speed=44;const tick=time=>{let dt=last?(time-last)/1000:0;last=time;speed+=((paused.current?0:44)-speed)*(1-Math.exp(-8*dt));el.scrollLeft+=speed*dt;if(el.scrollLeft>=el.scrollWidth/2)el.scrollLeft-=el.scrollWidth/2;raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf)},[desktop]);
 const keyDown=e=>{const el=track.current;const step=el.firstElementChild.getBoundingClientRect().width+parseFloat(getComputedStyle(el).columnGap);const n=Math.min(4,Math.round((desktop?el.scrollLeft%(el.scrollWidth/2):el.scrollLeft)/step));let next={ArrowLeft:n-1,ArrowRight:n+1,Home:0,End:4}[e.key];if(next!==undefined){e.preventDefault();el.scrollTo({left:Math.max(0,Math.min(4,next))*step,behavior:'smooth'})}};
 return <section className="testimonials" aria-label="Testimonials section">
 <div className="title-strip"><AnimatedHeading/><div className="cta"><a href="https://onboarding.novo.co/signup" target="_blank" rel="noopener noreferrer" className="open-account"><span className="label-viewport"><span className="label-track"><span>Open account</span><span aria-hidden="true">Open account</span></span></span></a></div></div>
 <div className="carousel-shell" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))paused.current=false}}><div className="track-wrap"><div className="fade left"/><div className="fade right"/><div ref={track} className="testimonial-track" tabIndex={0} role="region" aria-label="Testimonials carousel" onKeyDown={keyDown} onFocus={()=>{if(desktop)paused.current=true}} onMouseEnter={()=>{if(desktop)paused.current=true}} onMouseLeave={()=>paused.current=false} onScroll={()=>{if(!desktop){const el=track.current;setActive(Math.min(4,Math.round(el.scrollLeft/(el.firstElementChild.offsetWidth+16))))}}}>
 {(desktop?[...cards,...cards]:cards).map((c,i)=><article className="slide" key={i} aria-hidden={i>=5?true:undefined}><div className="card"><div className="main"><div className="portrait"><img src={desktop?c.image:c.large} alt="" draggable="false"/></div><div className="copy"><p className="meta">{c.meta}</p><div className="body"><h3>{c.title}</h3><p className="quote">{c.quote}</p></div></div></div><div className="tags" aria-label="Customer tags">{c.tags.map((t,j)=><span key={j}>{t}</span>)}</div></div></article>)}
 </div></div></div><nav className="pagination" aria-label="Testimonials pagination">{cards.map((_,i)=><span key={i} className={i===active?'active':''} aria-current={i===active?'true':undefined}/>)}</nav>
 </section>
}
