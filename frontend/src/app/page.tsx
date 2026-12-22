"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  UserCheck,
  Shield,
  Bot,
  Heart,
  Clock,
  Play,
  Pause,
} from "lucide-react";

function WorkChainLogo({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 52 52"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="WorkChain logo"
    >
      <rect width="52" height="52" rx="12" fill="#0f172a" />
      <rect
        x="12"
        y="15"
        width="9"
        height="22"
        rx="4.5"
        transform="rotate(-14 12 15)"
        fill="#ffffff"
      />
      <rect
        x="21.5"
        y="16"
        width="9"
        height="21"
        rx="4.5"
        transform="rotate(14 21.5 16)"
        fill="#3b82f6"
      />
      <rect
        x="31"
        y="13"
        width="9"
        height="24"
        rx="4.5"
        transform="rotate(14 31 13)"
        fill="#ffffff"
      />
    </svg>
  );
}

function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
      } ${className}`}
    >
      {children}
    </div>
  );
}

const STORY_CHAPTERS = [
  {
    step: "1",
    tab: "Sign Up",
    who: "Maya (Freelance Designer)",
    headline: "Maya joins in 30 seconds with just her email.",
    explanation:
      "No crypto wallet to install, no 12-word seed phrase to write down, and no gas fees to worry about. WorkChain sets up her account behind the scenes.",
    sceneTitle: "Email Sign-In → Instant Account",
    bubbles: [
      { actor: "Maya", text: "Types maya@studio.co and clicks Sign In" },
      { actor: "WorkChain", text: "Smart account created! Gas fees are covered automatically." },
    ],
    outcome: "Ready to work & receive USDC in < 60 seconds",
  },
  {
    step: "2",
    tab: "Prove Skills",
    who: "Maya + AI Vetting",
    headline: "She proves her skills privately, without leaking her ID.",
    explanation:
      "Maya answers 3 quick skill questions. WorkChain signs her Gold Tier badge, and her browser creates a private proof so clients see she's verified without ever seeing her passport or private info.",
    sceneTitle: "AI Assessment → Private Verified Badge",
    bubbles: [
      { actor: "AI Interviewer", text: "Evaluated portfolio & design process → Gold Tier (94/100)" },
      { actor: "Client View", text: "Sees: 'Verified Gold Designer ✓' (Zero personal docs exposed)" },
    ],
    outcome: "Portable proof she can show any client anywhere",
  },
  {
    step: "3",
    tab: "Safe Escrow & Tips",
    who: "Maya, Client & Moderator",
    headline: "The client locks payment BEFORE Maya starts working.",
    explanation:
      "No more chasing unpaid work. The client deposits $600 into escrow upfront. When Maya delivers, the client clicks Approve. If the client ghosts, a human moderator checks Maya's work and releases her pay. Creators can also receive direct fan tips.",
    sceneTitle: "Upfront Lock → Delivery → Safe Release",
    bubbles: [
      { actor: "Acme (Client)", text: "Locks $600 USDC in escrow before Day 1" },
      { actor: "Moderator (if needed)", text: "Client stalled? Moderator verifies Figma link & releases $600 to Maya." },
    ],
    outcome: "Zero 'client ran away without paying' risk",
  },
  {
    step: "4",
    tab: "Cash Out Early",
    who: "Maya + Pool Investors",
    headline: "Need cash today? Turn a 30-day contract into instant money.",
    explanation:
      "Maya has a $1,200 retainer due next month (or Leo has future music royalties). Instead of waiting, she lists the client-signed agreement, and investors fund it today, with a 15% safety buffer built in.",
    sceneTitle: "Waiting 30 Days → Instant Advance Today",
    bubbles: [
      { actor: "Maya", text: "Lists client-signed $1,200 retainer (Gold Tier = lowest 4% fee)" },
      { actor: "Investor Pool", text: "Funds advance immediately; 15% reserve protects investors." },
    ],
    outcome: "Instant working capital (simulated in testnet demo)",
  },
  {
    step: "5",
    tab: "AI Bill Assistant",
    who: "Maya's AI Ops Agent",
    headline: "Her AI assistant pays small work bills, and asks before big ones.",
    explanation:
      "Maya lets her AI assistant handle recurring tools like her $15 Figma bill automatically. But if it tries to pay $250 (above her $100 rule), it pauses and waits for Maya to click Approve.",
    sceneTitle: "Automated Small Bills + Human Approval Gate",
    bubbles: [
      { actor: "AI Agent", text: "Paid $15 to Figma Pro (allowed vendor, under $100 limit) ✓" },
      { actor: "AI Agent", text: "Paused $250 Annual Tool bill → Waiting for Maya's approval ⏸" },
    ],
    outcome: "Hands-free ops with strict onchain spending limits",
  },
];

export default function LandingPage() {
  const [chapter, setChapter] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  useEffect(() => {
    if (!autoPlay) return;
    const id = setInterval(() => {
      setChapter((c) => (c + 1) % STORY_CHAPTERS.length);
    }, 4500);
    return () => clearInterval(id);
  }, [autoPlay]);

  const current = STORY_CHAPTERS[chapter];

  return (
    <div className="min-h-screen bg-[#eef2f7] text-slate-900 flex flex-col">
      {/* Navbar */}
      <header className="bg-white/90 backdrop-blur-md border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="transition-transform duration-200 group-hover:scale-105">
              <WorkChainLogo size={34} />
            </div>
            <span className="font-extrabold text-lg tracking-tight text-slate-900">
              WorkChain
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-slate-900 transition">
              How it works
            </a>
            <a href="#stories" className="hover:text-slate-900 transition">
              Real examples
            </a>
            <a href="#safety" className="hover:text-slate-900 transition">
              Why it&apos;s safe
            </a>
          </nav>

          <Link
            href="/app"
            className="group px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition inline-flex items-center gap-2"
          >
            Try the App
            <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        </div>
      </header>

      {/* Hero Section with Human Illustration */}
      <section className="bg-white bg-dot-grid border-b border-slate-200 overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 md:py-20 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6 animate-fade-up">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.1]">
              Get hired, get paid safely, and never wait 30 days for your money.
            </h1>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
              Whether you&apos;re a designer, developer, therapist, tutor, writer, or
              musician: sign up with your email, prove your skills privately, lock client
              pay upfront before you start, accept fan tips, and let an AI assistant pay
              your work bills within your limits.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/app"
                className="group px-6 py-3 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition inline-flex items-center gap-2 shadow-sm hover:shadow-md"
              >
                Try It Live (No Wallet Needed)
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
              <a
                href="#how-it-works"
                className="px-6 py-3 rounded-lg bg-white text-slate-800 border border-slate-300 text-sm font-semibold hover:bg-slate-50 transition"
              >
                See How It Works
              </a>
            </div>
          </div>

          {/* Right: Editorial Human Illustration + Floating Live Badges */}
          <div className="lg:col-span-6 relative animate-fade-up" style={{ animationDelay: "120ms" }}>
            <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-xl bg-[#eef2f7]">
              <img
                src="/images/hero-humans.jpg"
                alt="People working online: a designer, an online therapist/consultant, and a musician"
                className="w-full h-auto object-cover"
              />
            </div>

            {/* Floating Human Activity Pills */}
            <div className="hidden sm:flex items-center gap-2.5 bg-white/95 backdrop-blur border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-lg absolute -bottom-4 left-4 animate-float-slow">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span className="text-xs font-semibold text-slate-800">
                Maya locked <strong>$600</strong> client escrow before starting
              </span>
            </div>

            <div
              className="hidden sm:flex items-center gap-2.5 bg-white/95 backdrop-blur border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-lg absolute -top-4 right-4 animate-float-slow"
              style={{ animationDelay: "1.2s" }}
            >
              <Heart className="w-4 h-4 text-pink-600" />
              <span className="text-xs font-semibold text-slate-800">
                Leo received <strong>+$25</strong> direct fan tip (0 gas)
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Story: How WorkChain Works */}
      <section id="how-it-works" className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-16">
        <Reveal>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                How the App Works · Step by Step
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
                Follow Maya&apos;s journey from sign-up to payday
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setAutoPlay((p) => !p)}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {autoPlay ? "Pause Walkthrough" : "Auto-Play"}
            </button>
          </div>
        </Reveal>

        {/* Chapter Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-3">
          {STORY_CHAPTERS.map((c, idx) => {
            const active = idx === chapter;
            return (
              <button
                key={c.step}
                type="button"
                onClick={() => {
                  setChapter(idx);
                  setAutoPlay(false);
                }}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-all ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                    : "bg-white text-slate-700 border-slate-200 hover:border-blue-300"
                }`}
              >
                {c.step}. {c.tab}
              </button>
            );
          })}
        </div>

        {/* Interactive Story Card */}
        <div
          key={chapter}
          className="mt-3 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm grid lg:grid-cols-12 gap-8 items-center animate-fade-up"
        >
          <div className="lg:col-span-6 space-y-4">
            <span className="inline-block text-xs font-bold px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
              {current.who}
            </span>
            <h3 className="text-2xl font-bold text-slate-900 leading-snug">
              {current.headline}
            </h3>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {current.explanation}
            </p>
            <div className="pt-2 flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{current.outcome}</span>
            </div>
          </div>

          <div className="lg:col-span-6 bg-[#eef2f7] border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {current.sceneTitle}
            </div>
            {current.bubbles.map((b, i) => (
              <div
                key={i}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  {b.actor}
                </div>
                <div className="text-sm font-medium text-slate-800">{b.text}</div>
              </div>
            ))}
            {autoPlay && (
              <div className="h-1 w-full bg-slate-200 rounded-full overflow-hidden mt-2">
                <div key={chapter} className="h-full bg-blue-600 rounded-full animate-progress" />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Real People Examples */}
      <section id="stories" className="bg-white border-t border-b border-slate-200 py-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <Reveal>
            <div className="mb-8">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                Real People, Any Online Job
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
                Built for how real people actually work online
              </h2>
            </div>
          </Reveal>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                name: "Maya · UI Designer & Dev",
                tag: "Client Milestones & Early Cash",
                quote:
                  "My clients lock payment in escrow before I open Figma. If I have a 30-day retainer, I can cash it out today instead of waiting.",
              },
              {
                name: "Dr. Sam · Online Therapist & Tutor",
                tag: "Private Credentials",
                quote:
                  "Clients want to know I'm licensed, but I shouldn't have to email my passport to strangers. My ZK badge proves my license privately.",
              },
              {
                name: "Leo · Musician & Content Creator",
                tag: "Direct Tips & Royalties",
                quote:
                  "Listeners tip me directly with zero gas fees and no 30% platform cut, and I can fund my next album using future streaming royalties.",
              },
            ].map((person, i) => (
              <Reveal key={person.name} delay={i * 90}>
                <div className="h-full bg-[#eef2f7] border border-slate-200 rounded-xl p-6 space-y-3 hover:-translate-y-1 hover:shadow-md transition-all duration-200">
                  <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-white border border-slate-200 text-blue-700">
                    {person.tag}
                  </span>
                  <h3 className="font-bold text-lg text-slate-900">{person.name}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    &ldquo;{person.quote}&rdquo;
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Why It's Safe (Plain English) */}
      <section id="safety" className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-16">
        <Reveal>
          <div className="mb-8">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Built-In Protection
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              What happens if something goes wrong?
            </h2>
          </div>
        </Reveal>

        <div className="grid md:grid-cols-3 gap-5">
          {[
            {
              icon: <UserCheck className="w-5 h-5 text-blue-700" />,
              title: "Client refuses to approve?",
              body: "Because the client locked funds in escrow before work started, a human moderator reviews your submitted work and releases your pay.",
            },
            {
              icon: <Shield className="w-5 h-5 text-emerald-700" />,
              title: "Worried about data privacy?",
              body: "Your raw documents and scores never go onchain. Clients and platforms only see a verified proof that you meet the required tier.",
            },
            {
              icon: <Bot className="w-5 h-5 text-pink-700" />,
              title: "AI assistant overspending?",
              body: "Your AI agent can only pay vendors you allowlist, within daily caps, and any payment above your limit pauses until you click Approve.",
            },
          ].map((item, i) => (
            <Reveal key={item.title} delay={i * 80}>
              <div className="h-full bg-white border border-slate-200 rounded-xl p-6 space-y-2.5 shadow-xs">
                <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                  {item.icon}
                </div>
                <h3 className="font-bold text-base text-slate-900">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* CTA Banner */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-6 pb-14">
        <div className="bg-slate-900 text-white rounded-2xl p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-400">
              <Clock className="w-3.5 h-3.5" /> Takes less than 60 seconds
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold">
              See all 5 flows working in the interactive app.
            </h2>
            <p className="text-sm text-slate-300">
              Sign in with email, run AI vetting, test escrow &amp; moderator dispute
              resolution, mint a simulated RWA, and test AI agent guardrails.
            </p>
          </div>
          <Link
            href="/app"
            className="group shrink-0 px-6 py-3.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-500 transition inline-flex items-center gap-2"
          >
            Launch WorkChain App
            <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
        <div className="flex items-center gap-2.5">
          <WorkChainLogo size={22} />
          <span className="font-semibold text-slate-700">WorkChain</span>
          <span>· Built on Base Sepolia</span>
        </div>
        <Link href="/app" className="font-semibold text-blue-700 hover:underline">
          Open App →
        </Link>
      </footer>
    </div>
  );
}
