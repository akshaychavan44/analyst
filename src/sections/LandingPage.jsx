"use client";
// The landing page built from the 8 captured sections, top to bottom, plus our own "Tested with 100 questions" band.
// Sections touch window/document, so they only render in the browser.
import dynamic from "next/dynamic";

import "./site-navigation-and-banking/style.css";
import "./independent-business-banking/style.css";
import "./how-to-put-novo-to-work/style.css";
import "./business-owner-testimonials/style.css";
import "./business-banking-tools/style.css";
import "./banking-resources/style.css";
import "./closing-account-opening-call/style.css";
import "./footer/style.css";
import "./landing.css";

const SiteNavigationAndBanking = dynamic(() => import("./site-navigation-and-banking/App.jsx"), { ssr: false });
const IndependentBusinessBanking = dynamic(() => import("./independent-business-banking/App.jsx"), { ssr: false });
const HowToPutNovoToWork = dynamic(() => import("./how-to-put-novo-to-work/App.jsx"), { ssr: false });
const TestedWith100Questions = dynamic(() => import("./tested-with-100-questions/App.jsx"), { ssr: false });
const BusinessOwnerTestimonials = dynamic(() => import("./business-owner-testimonials/App.jsx"), { ssr: false });
const BusinessBankingTools = dynamic(() => import("./business-banking-tools/App.jsx"), { ssr: false });
const BankingResources = dynamic(() => import("./banking-resources/App.jsx"), { ssr: false });
const ClosingAccountOpeningCall = dynamic(() => import("./closing-account-opening-call/App.jsx"), { ssr: false });
const Footer = dynamic(() => import("./footer/App.jsx"), { ssr: false });

export default function LandingPage() {
  return (
    <>
      <div className="site-navigation-and-banking-root"><SiteNavigationAndBanking /></div>
      <div className="independent-business-banking-root"><IndependentBusinessBanking /></div>
      <div className="how-to-put-novo-to-work-root"><HowToPutNovoToWork /></div>
      <TestedWith100Questions />
      <div className="business-owner-testimonials-root"><BusinessOwnerTestimonials /></div>
      <div className="business-banking-tools-root"><BusinessBankingTools /></div>
      <div className="banking-resources-root"><BankingResources /></div>
      <div className="closing-account-opening-call-root"><ClosingAccountOpeningCall /></div>
      <div className="footer-root"><Footer /></div>
    </>
  );
}
