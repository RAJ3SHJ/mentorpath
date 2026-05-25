"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../../lib/auth-context";
import { signOut } from "firebase/auth";
import { auth, db } from "../../../lib/firebase";
import {
  collection, getDocs, doc, getDoc, setDoc, updateDoc,
  query, orderBy, serverTimestamp, where,
} from "firebase/firestore";

// ── Types ──────────────────────────────────────────────────────────────────────
interface Learner {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  goal: string;
  skills: string[];
  status: string;
  progress: number;
  mentorId?: string;
  mentorName?: string;
  daysWaiting?: number;
  currentItem?: string;
  assessmentSubmitted?: boolean;
  submittedAt?: { toDate?: () => Date } | null;
}

interface Question {
  id: string;
  type: "mcq" | "written";
  question: string;
  choices?: string[];
  correctIndex?: number;
  order: number;
}

interface AssessmentAnswer {
  questionId: string;
  type: "mcq" | "written";
  question: string;
  choices?: string[];
  correctIndex?: number;
  selectedIndex?: number;
  writtenAnswer?: string;
}

interface VaultItem {
  id: string;
  type: "video" | "link" | "pdf" | "article";
  title: string;
  meta?: string;
  url?: string;
  active?: boolean;
}

interface RoadmapItem {
  id: string;
  title: string;
  type: string;
  targetDate: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const ini = (name: string) =>
  name.split(" ").map((w) => w[0]).join("").substring(0, 2).toUpperCase();

const AV_COLORS = [
  { bg: "#0d3060", color: "#F4B942" },
  { bg: "#0e7490", color: "#cffafe" },
  { bg: "#7c3aed", color: "#ede9fe" },
  { bg: "#be185d", color: "#fce7f3" },
];

function Avatar({ name, idx = 0, size = 30 }: { name: string; idx?: number; size?: number }) {
  const c = AV_COLORS[idx % AV_COLORS.length];
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: c.bg, color: c.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, flexShrink: 0 }}>
      {ini(name)}
    </div>
  );
}

function Badge({ cls, children }: { cls: string; children: React.ReactNode }) {
  const map: Record<string, { bg: string; color: string }> = {
    "b-wait": { bg: "var(--amp)", color: "var(--am)" },
    "b-rm": { bg: "var(--gp)", color: "var(--green)" },
    "b-done": { bg: "var(--purp)", color: "var(--purple)" },
    "b-new": { bg: "var(--infop)", color: "var(--info)" },
    "b-grey": { bg: "var(--g100)", color: "var(--g500)" },
  };
  const s = map[cls] ?? map["b-grey"];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9, fontSize: 10.5, fontWeight: 700, background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
      <span style={{ width: 4, height: 4, borderRadius: "50%", background: "currentColor", flexShrink: 0 }} />
      {children}
    </span>
  );
}

function ProgressBar({ pct, done = false, width = 90 }: { pct: number; done?: boolean; width?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <div style={{ width, height: 5, background: "var(--g200)", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: done ? "var(--green)" : "var(--gold)", borderRadius: 3 }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--g500)", minWidth: 28, textAlign: "right" }}>{pct}%</span>
    </div>
  );
}

function Toast({ msg, visible }: { msg: string; visible: boolean }) {
  return (
    <div style={{ position: "fixed", bottom: 18, right: 18, background: "var(--navy)", color: "#fff", padding: "9px 16px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 7, boxShadow: "var(--sh3)", zIndex: 1000, pointerEvents: "none", transition: "all .22s", opacity: visible ? 1 : 0, transform: visible ? "none" : "translateY(60px)" }}>
      <i className="ti ti-circle-check" style={{ color: "var(--gold)", fontSize: 14 }} />
      {msg}
    </div>
  );
}

const vaultIcon: Record<string, string> = { video: "ti-brand-youtube", link: "ti-external-link", pdf: "ti-file-type-pdf", article: "ti-article" };
const vaultIconColor: Record<string, { bg: string; color: string }> = {
  video: { bg: "#fef2f2", color: "#ef4444" },
  link: { bg: "var(--infop)", color: "var(--info)" },
  pdf: { bg: "#fff7ed", color: "#f97316" },
  article: { bg: "var(--gp)", color: "var(--green)" },
};

// ── Main Page ─────────────────────────────────────────────────────────────────
function MentorDashboard() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Data
  const [myLearners, setMyLearners] = useState<Learner[]>([]);
  const [alertLearners, setAlertLearners] = useState<Learner[]>([]);
  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  // UI state — sync with ?tab= URL param so sidebar links work
  const [activeTab, setActiveTab] = useState<"dashboard" | "mylearners" | "alerts" | "vault">("dashboard");

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "mylearners" || tab === "alerts" || tab === "vault") {
      setActiveTab(tab);
    } else {
      setActiveTab("dashboard");
    }
  }, [searchParams]);
  const [sortBy, setSortBy] = useState("status");
  const [vaultTab, setVaultTab] = useState<"video" | "link" | "pdf" | "article">("video");

  // Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardLearner, setWizardLearner] = useState<Learner | null>(null);
  const [wizardAnswers, setWizardAnswers] = useState<AssessmentAnswer[]>([]);
  const [wizStep, setWizStep] = useState(1);
  const [feedback, setFeedback] = useState("");
  const [rmVaultTab, setRmVaultTab] = useState<"video" | "link" | "pdf" | "article">("video");
  const [selectedItems, setSelectedItems] = useState<Map<string, RoadmapItem>>(new Map());
  const [rmNotes, setRmNotes] = useState("");
  const [rmTargetDate, setRmTargetDate] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => setToastVisible(false), 3000);
  };

  const loadData = useCallback(async () => {
    if (!user) return;
    setDataLoading(true);
    try {
      const [learnersSnap, vaultSnap, questionsSnap] = await Promise.all([
        getDocs(collection(db, "learners")),
        getDocs(collection(db, "vault")),
        getDocs(query(collection(db, "questions"), orderBy("order"))),
      ]);

      const allLearners = learnersSnap.docs.map(d => ({ id: d.id, ...d.data() } as Learner));
      setMyLearners(allLearners.filter(l => l.mentorId === user.uid || l.mentorName?.toLowerCase().includes((user.displayName ?? "").toLowerCase().split(" ")[0].toLowerCase())));
      setAlertLearners(allLearners.filter(l => l.status === "awaiting-mentor" || (!l.mentorId && !l.mentorName && l.assessmentSubmitted)));

      setVaultItems(vaultSnap.docs.map(d => ({ id: d.id, ...d.data() } as VaultItem)).filter(v => v.active !== false));
      setQuestions(questionsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question)));
    } catch (e) {
      console.error(e);
    }
    setDataLoading(false);
  }, [user]);

  useEffect(() => {
    if (!authLoading && user) loadData();
  }, [authLoading, user, loadData]);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "mentor")) router.replace("/login");
  }, [authLoading, user, router]);

  if (authLoading || !user || user.role !== "mentor") return null;

  // ── Wizard helpers ────────────────────────────────────────────────────────
  function openWizard(learner: Learner) {
    setWizardLearner(learner);
    setFeedback(learner.status === "awaiting-feedback" ? "" : "");
    setSelectedItems(new Map());
    setRmNotes("");
    setRmTargetDate("");
    setWizStep(1);
    setSent(false);
    // Build answers from questions + learner assessment data
    setWizardAnswers(questions.map(q => ({
      questionId: q.id,
      type: q.type,
      question: q.question,
      choices: q.choices,
      correctIndex: q.correctIndex,
      writtenAnswer: "",
    })));
    setWizardOpen(true);
  }

  function closeWizard() {
    setWizardOpen(false);
    setWizardLearner(null);
  }

  function toggleVaultItem(item: VaultItem) {
    const next = new Map(selectedItems);
    if (next.has(item.id)) {
      next.delete(item.id);
    } else {
      next.set(item.id, { id: item.id, title: item.title, type: item.type, targetDate: "" });
    }
    setSelectedItems(next);
  }

  function updateItemDate(id: string, date: string) {
    const next = new Map(selectedItems);
    const item = next.get(id);
    if (item) { next.set(id, { ...item, targetDate: date }); setSelectedItems(next); }
  }

  function removeItem(id: string) {
    const next = new Map(selectedItems);
    next.delete(id);
    setSelectedItems(next);
  }

  async function sendRoadmap() {
    if (!wizardLearner) return;
    setSending(true);
    try {
      await setDoc(doc(db, "roadmaps", wizardLearner.id), {
        learnerId: wizardLearner.id,
        learnerName: `${wizardLearner.firstName} ${wizardLearner.lastName}`,
        mentorId: user!.uid,
        mentorName: user!.displayName,
        feedback,
        items: Array.from(selectedItems.values()),
        notes: rmNotes,
        targetDate: rmTargetDate,
        createdAt: serverTimestamp(),
        status: "active",
      });
      await updateDoc(doc(db, "learners", wizardLearner.id), {
        status: "roadmap",
        mentorId: user!.uid,
        mentorName: user!.displayName,
        progress: 0,
        currentItem: selectedItems.size > 0 ? Array.from(selectedItems.values())[0].title : "",
      });
      setSent(true);
      showToast(`Roadmap sent to ${wizardLearner.firstName}!`);
      loadData();
    } catch (e) {
      console.error(e);
    }
    setSending(false);
  }

  async function connectLearner(learner: Learner) {
    try {
      await updateDoc(doc(db, "learners", learner.id), {
        mentorId: user!.uid,
        mentorName: user!.displayName,
        status: "awaiting-feedback",
      });
      showToast(`Connected with ${learner.firstName}!`);
      loadData();
    } catch (e) { console.error(e); }
  }

  // ── Stat counts ───────────────────────────────────────────────────────────
  const awaitingAction = myLearners.filter(l => l.status === "awaiting-feedback").length;
  const onRoadmap = myLearners.filter(l => l.status === "roadmap").length;
  const completed = myLearners.filter(l => l.status === "completed").length;

  // ── Sorted learners ───────────────────────────────────────────────────────
  const sortedLearners = [...myLearners].sort((a, b) => {
    if (sortBy === "name") return `${a.firstName}${a.lastName}`.localeCompare(`${b.firstName}${b.lastName}`);
    if (sortBy === "prog") return b.progress - a.progress;
    const order: Record<string, number> = { "awaiting-feedback": 0, roadmap: 1, completed: 2 };
    return (order[a.status] ?? 3) - (order[b.status] ?? 3);
  });

  const filteredVault = vaultItems.filter(v => v.type === vaultTab);
  const filteredRmVault = vaultItems.filter(v => v.type === rmVaultTab);

  // ── Status badge helper ───────────────────────────────────────────────────
  function statusBadge(status: string) {
    if (status === "awaiting-feedback") return <Badge cls="b-wait">Awaiting Feedback</Badge>;
    if (status === "roadmap") return <Badge cls="b-rm">On Roadmap</Badge>;
    if (status === "completed") return <Badge cls="b-done">Completed</Badge>;
    return <Badge cls="b-grey">{status}</Badge>;
  }

  const tabTitles: Record<string, string> = { dashboard: "Dashboard", mylearners: "My Learners", alerts: "New Submissions", vault: "Content Vault" };
  const tabSubs: Record<string, string> = {
    dashboard: `Welcome back, ${user.displayName ?? "Mentor"}`,
    mylearners: "All your assigned learners",
    alerts: "Learners awaiting a mentor — first to connect wins",
    vault: "Browse all available learning resources",
  };

  // ── Step validity ─────────────────────────────────────────────────────────
  const canProceed = () => {
    if (wizStep === 3 && !feedback.trim()) return false;
    return true;
  };

  // ── Render wizard step content ────────────────────────────────────────────
  function WizardStepContent() {
    const l = wizardLearner!;
    const fullName = `${l.firstName} ${l.lastName}`;

    if (wizStep === 1) return (
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Learner Profile</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
          {[
            ["Full Name", fullName],
            ["Career Goal", l.goal || "—"],
            ["Username", `@${l.username}`],
            ["Email", l.email],
          ].map(([label, value]) => (
            <div key={label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 5 }}>{label}</div>
              <div style={{ fontSize: 13.5, color: "var(--g900)", fontWeight: 500 }}>{value}</div>
            </div>
          ))}
        </div>
        <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px", marginBottom: 14 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8 }}>Current Skills</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {(l.skills ?? []).length > 0
              ? l.skills.map(s => <span key={s} style={{ background: "var(--navy)", color: "var(--gold)", padding: "3px 9px", borderRadius: 10, fontSize: 11.5, fontWeight: 600 }}>{s}</span>)
              : <span style={{ color: "var(--g400)", fontSize: 12.5 }}>No skills listed</span>}
          </div>
        </div>
        <div style={{ background: "var(--infop)", border: "1px solid #bfdbfe", borderRadius: "var(--rs)", padding: "11px 13px", fontSize: 12.5, color: "var(--info)", display: "flex", alignItems: "center", gap: 8 }}>
          <i className="ti ti-info-circle" style={{ flexShrink: 0 }} />
          Review the learner's background carefully before proceeding to their assessment answers.
        </div>
      </div>
    );

    if (wizStep === 2) return (
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 10 }}>Assessment Responses</div>
        <div style={{ display: "flex", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
          {[
            { bg: "var(--infop)", border: "var(--info)", label: "Learner's answer" },
            { bg: "var(--gp)", border: "var(--green)", label: "Correct answer" },
            { bg: "var(--gp)", border: "var(--green)", label: "Both match ✓" },
          ].map(leg => (
            <div key={leg.label} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "var(--g500)" }}>
              <div style={{ width: 11, height: 11, borderRadius: 3, background: leg.bg, border: `1.5px solid ${leg.border}`, flexShrink: 0 }} />
              {leg.label}
            </div>
          ))}
        </div>
        {questions.length === 0 && <p style={{ color: "var(--g400)", fontSize: 13 }}>No assessment questions found.</p>}
        {questions.map((q, qi) => (
          <div key={q.id} style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px", marginBottom: 10 }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 4 }}>{q.type === "mcq" ? "Multiple Choice" : "Written"} · Q{qi + 1}</div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)", lineHeight: 1.5, marginBottom: 8 }}>{q.question}</div>
            {q.type === "mcq" && q.choices && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                {q.choices.map((ch, ci) => {
                  const isCorrect = ci === q.correctIndex;
                  return (
                    <div key={ci} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 9px", borderRadius: 5, fontSize: 12, border: `1.5px solid ${isCorrect ? "var(--green)" : "var(--g200)"}`, background: isCorrect ? "var(--gp)" : "transparent", color: isCorrect ? "var(--green)" : "var(--g500)", fontWeight: isCorrect ? 600 : 400 }}>
                      <span style={{ fontSize: 10, fontWeight: 700 }}>{String.fromCharCode(65 + ci)}.</span>
                      {ch}
                      {isCorrect && <i className="ti ti-check" style={{ marginLeft: "auto", fontSize: 11 }} />}
                    </div>
                  );
                })}
              </div>
            )}
            {q.type === "written" && (
              <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: 5, padding: "9px 11px", fontSize: 12.5, color: "var(--g700)", lineHeight: 1.65, fontStyle: "italic" }}>
                No written response recorded yet.
              </div>
            )}
          </div>
        ))}
      </div>
    );

    if (wizStep === 3) return (
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Write Your Feedback</div>
        <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", overflow: "hidden" }}>
          <div style={{ padding: "11px 13px", background: "var(--g50)", borderBottom: "1px solid var(--g100)", fontSize: 11.5, fontWeight: 700, color: "var(--g700)", display: "flex", alignItems: "center", gap: 6 }}>
            <i className="ti ti-message-circle" style={{ color: "var(--navy)" }} />
            Mentor Feedback — visible to you and admin only.
          </div>
          <textarea
            value={feedback}
            onChange={e => setFeedback(e.target.value)}
            placeholder="e.g. Aditya has a strong technical background but needs to develop stakeholder communication skills..."
            style={{ width: "100%", padding: "12px 13px", border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: "var(--g900)", resize: "vertical", minHeight: 120, outline: "none", background: "var(--w)" }}
          />
        </div>
        <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "13px 14px", marginTop: 14 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--am)", marginBottom: 7, display: "flex", alignItems: "center", gap: 5 }}>
            <i className="ti ti-bulb" style={{ color: "var(--am)" }} />What to cover in feedback
          </div>
          {["Note the learner's strengths based on their assessment", "Identify specific skill gaps you observed", "Set expectations for the roadmap ahead", "Note any concerns about time commitment or focus areas"].map(tip => (
            <div key={tip} style={{ fontSize: 12, color: "var(--g700)", padding: "3px 0", display: "flex", alignItems: "flex-start", gap: 6, lineHeight: 1.5 }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--gold-d)", flexShrink: 0, marginTop: 5 }} />
              {tip}
            </div>
          ))}
        </div>
      </div>
    );

    if (wizStep === 4) {
      const rmItems = Array.from(selectedItems.values());
      return (
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 4 }}>Build the Roadmap</div>
          <div style={{ fontSize: 12.5, color: "var(--g500)", marginBottom: 14 }}>Select resources from the vault and set a target date for each item.</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            {/* Left: vault picker */}
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-database" style={{ color: "var(--navy)" }} />Pick from Vault
              </div>
              <div style={{ display: "flex", gap: 2, background: "var(--g100)", padding: 2, borderRadius: 6, marginBottom: 8 }}>
                {(["video", "link", "pdf", "article"] as const).map(t => (
                  <button key={t} onClick={() => setRmVaultTab(t)} style={{ flex: 1, padding: "5px 4px", borderRadius: 4, border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 11, fontWeight: 600, cursor: "pointer", transition: "all .14s", color: rmVaultTab === t ? "var(--navy)" : "var(--g500)", background: rmVaultTab === t ? "var(--w)" : "transparent", boxShadow: rmVaultTab === t ? "var(--sh1)" : "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 3 }}>
                    <i className={`ti ${vaultIcon[t]}`} style={{ fontSize: 12 }} />
                    {t === "video" ? "Video" : t === "link" ? "Links" : t === "pdf" ? "PDF" : "Article"}
                  </button>
                ))}
              </div>
              <div style={{ border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", background: "var(--w)", maxHeight: 220, overflowY: "auto" }}>
                {filteredRmVault.length === 0 && <div style={{ padding: 16, textAlign: "center", color: "var(--g400)", fontSize: 12 }}>No items</div>}
                {filteredRmVault.map(item => {
                  const sel = selectedItems.has(item.id);
                  const ic = vaultIconColor[item.type];
                  return (
                    <div key={item.id} onClick={() => toggleVaultItem(item)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", borderBottom: "1px solid var(--g100)", cursor: "pointer", transition: "background .1s", background: sel ? "rgba(10,37,64,.05)" : "transparent", borderLeft: sel ? "3px solid var(--navy)" : "3px solid transparent" }}>
                      <div style={{ width: 26, height: 26, borderRadius: 5, background: ic.bg, color: ic.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, flexShrink: 0 }}>
                        <i className={`ti ${vaultIcon[item.type]}`} />
                      </div>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--g900)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.title}</span>
                      {sel && <i className="ti ti-check" style={{ color: "var(--navy)", fontSize: 14, flexShrink: 0 }} />}
                    </div>
                  );
                })}
              </div>
            </div>
            {/* Right: selected */}
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-map" style={{ color: "var(--navy)" }} />
                Roadmap Items <span style={{ color: "var(--g400)", fontWeight: 400 }}>({rmItems.length} items)</span>
              </div>
              {rmItems.length === 0 && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 28, color: "var(--g400)", textAlign: "center", border: "2px dashed var(--g200)", borderRadius: "var(--rs)" }}>
                  <i className="ti ti-map-2" style={{ fontSize: 28, color: "var(--g300)", marginBottom: 8 }} />
                  <p style={{ fontSize: 12, lineHeight: 1.6 }}>Select resources from the vault on the left to build the roadmap</p>
                </div>
              )}
              {rmItems.map(item => {
                const ic = vaultIconColor[item.type];
                return (
                  <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "var(--g50)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 6 }}>
                    <div style={{ width: 24, height: 24, borderRadius: 5, background: ic?.bg, color: ic?.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, flexShrink: 0 }}>
                      <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--g900)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.title}</span>
                    <input type="date" value={item.targetDate} onChange={e => updateItemDate(item.id, e.target.value)} style={{ padding: "4px 7px", border: "1.5px solid var(--g200)", borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: "var(--g700)", background: "var(--w)", outline: "none", width: 120, flexShrink: 0 }} />
                    <button onClick={() => removeItem(item.id)} style={{ background: "none", border: "none", color: "var(--g300)", cursor: "pointer", fontSize: 14, padding: 2 }}>
                      <i className="ti ti-trash" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          {/* Notes + overall date */}
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
              <i className="ti ti-notes" style={{ color: "var(--navy)" }} />Mentor Guidance Note <span style={{ fontWeight: 400, color: "var(--g400)" }}>(shown to learner)</span>
            </div>
            <textarea value={rmNotes} onChange={e => setRmNotes(e.target.value)} placeholder="e.g. Start with the PM video first — it covers the core concepts..." style={{ width: "100%", padding: "12px 13px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: "var(--g900)", resize: "vertical", minHeight: 80, outline: "none", background: "var(--w)" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "9px 12px" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--g700)", whiteSpace: "nowrap" }}><i className="ti ti-calendar-due" style={{ color: "var(--navy)" }} /> Target Completion Date</span>
              <input type="date" value={rmTargetDate} onChange={e => setRmTargetDate(e.target.value)} style={{ padding: "4px 7px", border: "1.5px solid var(--g200)", borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 11, color: "var(--g700)", background: "var(--w)", outline: "none", width: 140 }} />
              <span style={{ fontSize: 11.5, color: "var(--g400)" }}>Shown on learner's roadmap</span>
            </div>
          </div>
        </div>
      );
    }

    if (wizStep === 5) {
      const rmItems = Array.from(selectedItems.values());
      return (
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Review & Send Roadmap</div>
          {/* Learner */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>Learner</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 13px", background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)" }}>
              <Avatar name={fullName} idx={0} />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>{fullName}</div>
                <div style={{ fontSize: 12, color: "var(--g500)" }}>{l.goal}</div>
              </div>
            </div>
          </div>
          {/* Feedback */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>Feedback written</div>
            <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "10px 12px", fontSize: 12.5, color: "var(--g700)", lineHeight: 1.65, fontStyle: "italic" }}>
              {feedback || "—"}
            </div>
          </div>
          {/* Roadmap items */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>
              Roadmap items — {rmItems.length} resources
            </div>
            {rmItems.map(item => {
              const ic = vaultIconColor[item.type];
              return (
                <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 6 }}>
                  <div style={{ width: 24, height: 24, borderRadius: 5, background: ic?.bg, color: ic?.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>
                    <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--g900)", flex: 1 }}>{item.title}</span>
                  {item.targetDate && <span style={{ fontSize: 11, color: "var(--g400)" }}>{item.targetDate}</span>}
                </div>
              );
            })}
            {rmNotes && <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "10px 12px", marginTop: 8, fontSize: 12.5, color: "var(--g700)", lineHeight: 1.65 }}>{rmNotes}</div>}
            {rmTargetDate && <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 7, fontSize: 12, color: "var(--g500)" }}><i className="ti ti-calendar" style={{ color: "var(--navy)" }} />Target completion: <b style={{ color: "var(--navy)" }}>{rmTargetDate}</b></div>}
          </div>
          {!sent ? (
            <div style={{ background: "linear-gradient(135deg,var(--navy),var(--navy-m))", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 13, marginTop: 16 }}>
              <i className="ti ti-send" style={{ fontSize: 28, color: "var(--gold)" }} />
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>Ready to send this roadmap?</div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,.55)", marginTop: 2 }}>The learner will be notified in-app immediately. You can update the roadmap anytime.</div>
              </div>
            </div>
          ) : (
            <div style={{ background: "var(--gp)", border: "1px solid var(--green)", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 13, marginTop: 16 }}>
              <i className="ti ti-circle-check" style={{ fontSize: 28, color: "var(--green)" }} />
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--green)" }}>Roadmap sent successfully!</div>
                <div style={{ fontSize: 12, color: "var(--g600)", marginTop: 2 }}>The learner can now view their roadmap in-app.</div>
              </div>
            </div>
          )}
        </div>
      );
    }
    return null;
  }

  // ── Stepper ───────────────────────────────────────────────────────────────
  const STEPS = ["Profile", "Assessment", "Feedback", "Roadmap", "Send"];

  // ── Main render ───────────────────────────────────────────────────────────
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      {/* Top bar */}
      <div style={{ background: "var(--w)", borderBottom: "1px solid var(--g200)", padding: "0 20px", height: 54, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, boxShadow: "var(--sh1)", position: "sticky", top: 0, zIndex: 20 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{tabTitles[activeTab]}</div>
          <div style={{ fontSize: 11, color: "var(--g400)" }}>{tabSubs[activeTab]}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ background: "var(--g100)", border: "1px solid var(--g200)", borderRadius: 20, padding: "3px 10px", fontSize: 11, fontWeight: 600, color: "var(--g500)", display: "flex", alignItems: "center", gap: 4 }}>
            <i className="ti ti-calendar" style={{ fontSize: 11 }} />May 2026
          </div>
          <button onClick={() => setActiveTab("alerts")} style={{ position: "relative", width: 34, height: 34, background: "var(--amp)", border: "1.5px solid #fcd34d", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <i className="ti ti-bell" style={{ fontSize: 16, color: "var(--am)" }} />
            {alertLearners.length > 0 && <span style={{ position: "absolute", top: 3, right: 3, width: 7, height: 7, background: "var(--red)", borderRadius: "50%", border: "1.5px solid var(--w)" }} />}
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, padding: 18, overflowY: "auto" }}>
        {dataLoading ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 60 }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ width: 32, height: 32, border: "3px solid var(--g200)", borderTopColor: "var(--navy)", borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
              <p style={{ fontSize: 13, color: "var(--g400)" }}>Loading…</p>
            </div>
          </div>
        ) : (
          <>
            {/* ── DASHBOARD TAB ── */}
            {activeTab === "dashboard" && (
              <div>
                {/* Stat cards */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 11, marginBottom: 16 }}>
                  {[
                    { icon: "ti-users", n: myLearners.length, label: "My Learners", detail: "Active mentoring", detailColor: "var(--green)" },
                    { icon: "ti-bell-ringing", n: awaitingAction, label: "Awaiting Action", detail: "Needs your review", detailColor: "var(--am)", nColor: awaitingAction > 0 ? "var(--am)" : undefined },
                    { icon: "ti-map", n: onRoadmap, label: "On Roadmap", detail: "Actively learning", detailColor: "var(--green)" },
                    { icon: "ti-trophy", n: completed, label: "Completed", detail: "This month", detailColor: "var(--purple)", nColor: completed > 0 ? "var(--purple)" : undefined },
                  ].map(card => (
                    <div key={card.label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: 14, position: "relative", overflow: "hidden", boxShadow: "var(--sh1)" }}>
                      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "var(--gold)" }} />
                      <div style={{ width: 30, height: 30, background: "var(--gold-p)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
                        <i className={`ti ${card.icon}`} style={{ fontSize: 15, color: "var(--gold)" }} />
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 700, color: card.nColor ?? "var(--navy)", lineHeight: 1, marginBottom: 2 }}>{card.n}</div>
                      <div style={{ fontSize: 11, color: "var(--g400)" }}>{card.label}</div>
                      <div style={{ fontSize: 10, fontWeight: 600, marginTop: 3, color: card.detailColor }}>{card.detail}</div>
                    </div>
                  ))}
                </div>

                {/* Alert section */}
                {alertLearners.length > 0 && (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 6, borderBottom: "1.5px solid var(--g200)", marginBottom: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: "var(--info)", display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-bell-ringing" style={{ fontSize: 12 }} /> New Submissions</span>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 9, background: "var(--infop)", color: "var(--info)" }}>{alertLearners.length}</span>
                    </div>
                    <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14, borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                      {alertLearners.map((l, i) => (
                        <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < alertLearners.length - 1 ? "1px solid var(--g100)" : "none" }}>
                          <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                            <div style={{ fontSize: 11.5, color: "var(--g500)", marginTop: 1 }}>{l.goal}</div>
                          </div>
                          <Badge cls="b-new">New</Badge>
                          <button onClick={() => connectLearner(l)} style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                            <i className="ti ti-user-plus" style={{ fontSize: 12 }} />Connect
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* My learners sort + list */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--g500)" }}>All Learners</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ padding: "5px 10px", border: "1.5px solid var(--g200)", borderRadius: 6, fontFamily: "'DM Sans',sans-serif", fontSize: 12, color: "var(--g700)", background: "var(--w)", outline: "none", cursor: "pointer" }}>
                      <option value="status">Sort by Status</option>
                      <option value="name">Sort by Name</option>
                      <option value="prog">Sort by Progress %</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 6, borderBottom: "1.5px solid var(--g200)", marginBottom: 0 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: "var(--navy)", display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-users" style={{ fontSize: 12 }} /> My Learners</span>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 9, background: "var(--g100)", color: "var(--g500)" }}>{sortedLearners.length}</span>
                </div>
                <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                  {sortedLearners.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 13 }}>No learners assigned yet</div>}
                  {sortedLearners.map((l, i) => (
                    <div key={l.id} onClick={() => l.status !== "completed" && openWizard(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < sortedLearners.length - 1 ? "1px solid var(--g100)" : "none", cursor: l.status !== "completed" ? "pointer" : "default", transition: "background .12s" }}
                      onMouseEnter={e => { if (l.status !== "completed") (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                      <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                        <div style={{ fontSize: 11.5, color: "var(--g500)", marginTop: 1, display: "flex", alignItems: "center", gap: 6 }}>
                          {l.goal}
                          {l.daysWaiting && l.daysWaiting > 0 ? <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--red)", background: "var(--rp)", padding: "2px 7px", borderRadius: 5, display: "inline-flex", alignItems: "center", gap: 3 }}><i className="ti ti-clock" style={{ fontSize: 10 }} />{l.daysWaiting}d waiting</span> : null}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        {statusBadge(l.status)}
                        <ProgressBar pct={l.progress ?? 0} done={l.progress === 100} />
                        {l.status !== "completed" ? (
                          <button onClick={e => { e.stopPropagation(); openWizard(l); }} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                            <i className="ti ti-arrow-right" style={{ fontSize: 11 }} />{l.status === "awaiting-feedback" ? "Review" : "Edit"}
                          </button>
                        ) : <Badge cls="b-done">Done ✓</Badge>}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Roadmap progress */}
                {onRoadmap > 0 && (
                  <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginTop: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Roadmap Progress</div>
                        <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>Learners actively on a learning plan</div>
                      </div>
                    </div>
                    {myLearners.filter(l => l.status === "roadmap").map((l, i) => (
                      <div key={l.id} onClick={() => openWizard(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < onRoadmap - 1 ? "1px solid var(--g100)" : "none", cursor: "pointer", transition: "background .12s" }}
                        onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                        onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                        <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                          <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-player-play" style={{ fontSize: 10, color: "var(--green)" }} />Currently: {l.currentItem || "—"}</div>
                        </div>
                        <ProgressBar pct={l.progress ?? 0} />
                        <button style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                          <i className="ti ti-eye" style={{ fontSize: 11 }} />View
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── MY LEARNERS TAB ── */}
            {activeTab === "mylearners" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>My Learners</div>
                    <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>All learners assigned to you</div>
                  </div>
                </div>
                {myLearners.length === 0 && <div style={{ padding: 28, textAlign: "center", color: "var(--g400)", fontSize: 13 }}>No learners assigned yet</div>}
                {myLearners.map((l, i) => (
                  <div key={l.id} onClick={() => l.status !== "completed" && openWizard(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < myLearners.length - 1 ? "1px solid var(--g100)" : "none", cursor: l.status !== "completed" ? "pointer" : "default", flexWrap: "wrap" }}
                    onMouseEnter={e => { if (l.status !== "completed") (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                    <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                      <div style={{ fontSize: 11.5, color: "var(--g500)", marginTop: 1 }}>{l.goal}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                        {(l.skills ?? []).slice(0, 4).map(s => <span key={s} style={{ background: "var(--navy)", color: "var(--gold)", padding: "2px 8px", borderRadius: 10, fontSize: 10.5, fontWeight: 600 }}>{s}</span>)}
                        {(l.skills ?? []).length > 4 && <span style={{ fontSize: 11, color: "var(--g400)" }}>+{l.skills.length - 4}</span>}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, marginLeft: "auto" }}>
                      {statusBadge(l.status)}
                      <ProgressBar pct={l.progress ?? 0} done={l.progress === 100} />
                    </div>
                    {l.status !== "completed" && (
                      <button onClick={e => { e.stopPropagation(); openWizard(l); }} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, marginLeft: 8 }}>
                        <i className="ti ti-arrow-right" style={{ fontSize: 11 }} />Open
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* ── ALERTS TAB ── */}
            {activeTab === "alerts" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>New Learner Submissions</div>
                    <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>First mentor to connect wins the learner</div>
                  </div>
                  <Badge cls="b-new">{alertLearners.length} new</Badge>
                </div>
                {alertLearners.length === 0 && (
                  <div style={{ padding: 40, textAlign: "center", color: "var(--g400)" }}>
                    <i className="ti ti-check" style={{ fontSize: 32, color: "var(--green)", display: "block", marginBottom: 10 }} />
                    All clear — no new submissions
                  </div>
                )}
                {alertLearners.map((l, i) => (
                  <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < alertLearners.length - 1 ? "1px solid var(--g100)" : "none" }}>
                    <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>
                        {l.firstName} {l.lastName}
                        <span style={{ marginLeft: 7, fontSize: 10, background: "var(--infop)", color: "var(--info)", padding: "1px 6px", borderRadius: 4, fontWeight: 700 }}>NEW</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--g500)", marginTop: 1 }}>Goal: {l.goal}</div>
                    </div>
                    <button onClick={() => connectLearner(l)} style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                      <i className="ti ti-user-plus" style={{ fontSize: 12 }} />Connect
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ── VAULT TAB ── */}
            {activeTab === "vault" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Content Vault</div>
                  <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>Browse all learning resources</div>
                </div>
                <div style={{ padding: 14 }}>
                  <div style={{ display: "flex", gap: 2, background: "var(--g100)", padding: 2, borderRadius: 6, marginBottom: 8 }}>
                    {(["video", "link", "pdf", "article"] as const).map(t => (
                      <button key={t} onClick={() => setVaultTab(t)} style={{ flex: 1, padding: "5px 4px", borderRadius: 4, border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 11, fontWeight: 600, cursor: "pointer", transition: "all .14s", color: vaultTab === t ? "var(--navy)" : "var(--g500)", background: vaultTab === t ? "var(--w)" : "transparent", boxShadow: vaultTab === t ? "var(--sh1)" : "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 3 }}>
                        <i className={`ti ${vaultIcon[t]}`} style={{ fontSize: 12 }} />
                        {t === "video" ? "YouTube" : t === "link" ? "Links" : t === "pdf" ? "PDFs" : "Articles"}
                      </button>
                    ))}
                  </div>
                  {filteredVault.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 12 }}>No items in this category</div>}
                  {filteredVault.map((item, i) => {
                    const ic = vaultIconColor[item.type];
                    return (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 11px", borderBottom: i < filteredVault.length - 1 ? "1px solid var(--g100)" : "none" }}>
                        <div style={{ width: 32, height: 32, borderRadius: 7, background: ic.bg, color: ic.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>
                          <i className={`ti ${vaultIcon[item.type]}`} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)" }}>{item.title}</div>
                          {item.meta && <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 2 }}>{item.meta}</div>}
                        </div>
                        {item.url && (
                          <a href={item.url} target="_blank" rel="noopener noreferrer" style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, textDecoration: "none" }}>
                            <i className="ti ti-external-link" style={{ fontSize: 11 }} />Open
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── ROADMAP WIZARD ── */}
      <div style={{ position: "fixed", inset: 0, zIndex: 40, background: "var(--g50)", display: "flex", flexDirection: "column", transform: wizardOpen ? "none" : "translateX(100%)", transition: "transform .35s cubic-bezier(.4,0,.2,1)", marginLeft: 210 }}>
        {/* Wizard topbar */}
        <div style={{ background: "var(--navy)", padding: "0 24px", height: 54, display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
          <button onClick={closeWizard} style={{ background: "rgba(255,255,255,.1)", border: "none", borderRadius: 7, width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#fff" }}>
            <i className="ti ti-arrow-left" />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: "#fff" }}>Learner Roadmap Setup</div>
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,.55)" }}>
              {wizardLearner ? `${wizardLearner.firstName} ${wizardLearner.lastName}` : "—"}
            </div>
          </div>
        </div>

        {/* Stepper */}
        <div style={{ background: "var(--w)", borderBottom: "1px solid var(--g200)", padding: "0 24px", display: "flex", alignItems: "center", justifyContent: "center", gap: 0, flexShrink: 0, height: 62 }}>
          {STEPS.map((label, idx) => {
            const stepNum = idx + 1;
            const isActive = wizStep === stepNum;
            const isDone = wizStep > stepNum;
            return (
              <div key={label} style={{ display: "flex", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 700, border: `2px solid ${isActive ? "var(--navy)" : isDone ? "var(--gold)" : "var(--g200)"}`, background: isActive ? "var(--navy)" : isDone ? "var(--gold)" : "var(--w)", color: isActive ? "#fff" : isDone ? "var(--navy)" : "var(--g400)", transition: "all .25s", flexShrink: 0 }}>
                    {isDone ? <i className="ti ti-check" style={{ fontSize: 12 }} /> : stepNum}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: isActive ? 700 : 600, color: isActive ? "var(--navy)" : isDone ? "var(--gold-d)" : "var(--g400)", whiteSpace: "nowrap", transition: "color .25s" }}>{label}</div>
                </div>
                {idx < STEPS.length - 1 && <div style={{ width: 48, height: 2, background: isDone ? "var(--gold)" : "var(--g200)", margin: "0 4px", flexShrink: 0, transition: "background .3s" }} />}
              </div>
            );
          })}
        </div>

        {/* Wizard body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px" }}>
          {wizardLearner && <WizardStepContent />}
        </div>

        {/* Wizard footer */}
        <div style={{ background: "var(--w)", borderTop: "1px solid var(--g200)", padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div style={{ fontSize: 12, color: "var(--g400)" }}>Step <b style={{ color: "var(--navy)" }}>{wizStep}</b> of <b style={{ color: "var(--navy)" }}>5</b></div>
          <div style={{ display: "flex", gap: 8 }}>
            {wizStep > 1 && !sent && (
              <button onClick={() => setWizStep(s => s - 1)} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-arrow-left" style={{ fontSize: 13 }} />Back
              </button>
            )}
            {wizStep < 5 && (
              <button onClick={() => canProceed() && setWizStep(s => s + 1)} disabled={!canProceed()} style={{ background: canProceed() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: canProceed() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", gap: 5 }}>
                Next <i className="ti ti-arrow-right" style={{ fontSize: 13 }} />
              </button>
            )}
            {wizStep === 5 && !sent && (
              <button onClick={sendRoadmap} disabled={sending} style={{ background: "var(--green)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: sending ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-send" style={{ fontSize: 13 }} />{sending ? "Sending…" : "Send to Learner"}
              </button>
            )}
            {sent && (
              <button onClick={closeWizard} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-check" style={{ fontSize: 13 }} />Done
              </button>
            )}
          </div>
        </div>
      </div>

      <Toast msg={toastMsg} visible={toastVisible} />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

export default function MentorDashboardPage() {
  return (
    <Suspense fallback={null}>
      <MentorDashboard />
    </Suspense>
  );
}
