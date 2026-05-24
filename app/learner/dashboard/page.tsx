"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../../lib/auth-context";
import { signOut } from "firebase/auth";
import { auth, db } from "../../../lib/firebase";
import {
  doc, getDoc, setDoc, updateDoc, collection, getDocs,
  query, orderBy, serverTimestamp,
} from "firebase/firestore";

// ── Types ──────────────────────────────────────────────────────────────────────
interface LearnerDoc {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  goal?: string;
  skills?: string[];
  onboardingComplete?: boolean;
  assessmentSubmitted?: boolean;
  mentorId?: string;
  mentorName?: string;
  mentorExpertise?: string;
  mentorFeedback?: string;
  status?: string;
  progress?: number;
}

interface Question {
  id: string;
  type: "mcq" | "written";
  question: string;
  choices?: string[];
  order: number;
}

interface RoadmapItem {
  id: string;
  title: string;
  type: string;
  targetDate?: string;
  status?: "todo" | "inprog" | "done";
  meta?: string;
}

interface RoadmapDoc {
  items: RoadmapItem[];
  notes?: string;
  targetDate?: string;
  mentorName?: string;
}

interface Notification {
  id: string;
  title: string;
  msg: string;
  time: string;
  icon: string;
  iconColor: string;
  iconBg: string;
  unread: boolean;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const GOAL_EXAMPLES = [
  "Become a Product Manager", "Become a Data Analyst", "Become a UX Designer",
  "Transition to Business Analysis", "Become a Software Engineer", "Move into Marketing",
];

const PRESET_SKILLS = [
  "Java", "Python", "SQL", "Excel", "Figma", "Agile", "Business Analysis",
  "Stakeholder Mgmt", "JIRA", "Tableau", "React", "Data Analysis", "Communication", "Project Mgmt", "HTML / CSS",
];

const vaultIcon: Record<string, string> = { video: "ti-brand-youtube", link: "ti-external-link", pdf: "ti-file-type-pdf", article: "ti-article" };
const vaultIconStyle: Record<string, { background: string; color: string }> = {
  video: { background: "#fef2f2", color: "#ef4444" },
  link: { background: "#eff6ff", color: "#2563eb" },
  pdf: { background: "#fff7ed", color: "#f97316" },
  article: { background: "#dcfce7", color: "#16a34a" },
};

function ini(name: string) {
  return name.split(" ").map(w => w[0]).join("").substring(0, 2).toUpperCase();
}

function Toast({ msg, visible }: { msg: string; visible: boolean }) {
  return (
    <div style={{ position: "fixed", bottom: 18, right: 18, background: "var(--navy)", color: "#fff", padding: "9px 16px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 7, boxShadow: "var(--sh3)", zIndex: 3000, pointerEvents: "none", transition: "all .22s", opacity: visible ? 1 : 0, transform: visible ? "none" : "translateY(60px)" }}>
      <i className="ti ti-circle-check" style={{ color: "var(--gold)", fontSize: 14 }} />
      {msg}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function LearnerDashboard() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [learnerDoc, setLearnerDoc] = useState<LearnerDoc | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [roadmap, setRoadmap] = useState<RoadmapDoc | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const [screen, setScreen] = useState<"onboarding" | "waiting" | "app">("onboarding");
  const [obStep, setObStep] = useState(1);
  const [goal, setGoal] = useState("");
  const [skills, setSkills] = useState<Set<string>>(new Set());
  const [skillInput, setSkillInput] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [submitting, setSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<"home" | "roadmap" | "mentor" | "notifs">("home");
  const [roadmapItems, setRoadmapItems] = useState<RoadmapItem[]>([]);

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
      const [learnerSnap, questionsSnap] = await Promise.all([
        getDoc(doc(db, "learners", user.uid)),
        getDocs(query(collection(db, "questions"), orderBy("order"))),
      ]);

      const ld = learnerSnap.exists() ? (learnerSnap.data() as LearnerDoc) : null;
      setLearnerDoc(ld);
      if (ld?.goal) setGoal(ld.goal);
      if (ld?.skills) setSkills(new Set(ld.skills));
      setQuestions(questionsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question)));

      if (!ld || !ld.onboardingComplete) {
        setScreen("onboarding");
      } else if (!ld.mentorId) {
        setScreen("waiting");
      } else {
        setScreen("app");
        const rmSnap = await getDoc(doc(db, "roadmaps", user.uid));
        if (rmSnap.exists()) {
          const rm = rmSnap.data() as RoadmapDoc;
          setRoadmap(rm);
          setRoadmapItems(rm.items ?? []);
        }
        const notifs: Notification[] = [];
        if (ld.mentorName) notifs.push({ id: "n1", unread: false, icon: "ti-user-check", iconColor: "#16a34a", iconBg: "#dcfce7", title: `${ld.mentorName} connected with you!`, msg: `Your mentor ${ld.mentorName} has accepted your submission.`, time: "Recently" });
        if (rmSnap.exists()) notifs.push({ id: "n2", unread: false, icon: "ti-map", iconColor: "#2563eb", iconBg: "#eff6ff", title: "Your roadmap is ready!", msg: `${ld.mentorName} has set your personalised learning roadmap. Open your roadmap to begin.`, time: "Recently" });
        notifs.push({ id: "n3", unread: false, icon: "ti-send", iconColor: "#64748b", iconBg: "#eef0f4", title: "Assessment submitted successfully", msg: "Your goal, skills and assessment have been sent to all available mentors.", time: "Earlier" });
        setNotifications(notifs);
      }
    } catch (e) { console.error(e); }
    setDataLoading(false);
  }, [user]);

  useEffect(() => { if (!authLoading && user) loadData(); }, [authLoading, user, loadData]);
  useEffect(() => { if (!authLoading && (!user || user.role !== "learner")) router.replace("/login"); }, [authLoading, user, router]);

  if (authLoading || !user || user.role !== "learner") return null;
  if (dataLoading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 32, height: 32, border: "3px solid var(--g200)", borderTopColor: "var(--navy)", borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
        <p style={{ fontSize: 13, color: "var(--g400)" }}>Loading…</p>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  const fullName = learnerDoc ? `${learnerDoc.firstName} ${learnerDoc.lastName}` : (user.displayName ?? "Learner");
  const firstName = learnerDoc?.firstName ?? (user.displayName?.split(" ")[0] ?? "Learner");

  // Onboarding
  function toggleSkill(s: string) { const n = new Set(skills); n.has(s) ? n.delete(s) : n.add(s); setSkills(n); }
  function addSkillManual() { const v = skillInput.trim(); if (!v) return; const n = new Set(skills); n.add(v); setSkills(n); setSkillInput(""); }
  function setAnswer(qId: string, v: string | number) { setAnswers(p => ({ ...p, [qId]: v })); }
  function canAdvanceOb() {
    if (obStep === 1) return goal.trim().length > 0;
    if (obStep === 2) return skills.size > 0;
    if (obStep === 3) return questions.every(q => answers[q.id] !== undefined && answers[q.id] !== "");
    return true;
  }
  async function submitOnboarding() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await setDoc(doc(db, "learners", user!.uid), {
        firstName: learnerDoc?.firstName ?? firstName,
        lastName: learnerDoc?.lastName ?? "",
        username: learnerDoc?.username ?? user!.email?.split("@")[0] ?? "",
        email: learnerDoc?.email ?? user!.email ?? "",
        goal, skills: Array.from(skills),
        onboardingComplete: true, assessmentSubmitted: true, status: "awaiting-mentor", progress: 0,
        submittedAt: serverTimestamp(),
        assessmentAnswers: questions.map(q => ({ questionId: q.id, type: q.type, question: q.question, answer: answers[q.id] ?? "" })),
      }, { merge: true });
      setScreen("waiting");
    } catch (e) { console.error(e); }
    setSubmitting(false);
  }

  // Roadmap
  const doneCount = roadmapItems.filter(i => i.status === "done").length;
  const inprogCount = roadmapItems.filter(i => i.status === "inprog").length;
  const todoCount = roadmapItems.filter(i => !i.status || i.status === "todo").length;
  const totalItems = roadmapItems.length;
  const progressPct = totalItems > 0 ? Math.round((doneCount / totalItems) * 100) : 0;
  const upNext = roadmapItems.find(i => i.status === "inprog") ?? roadmapItems.find(i => !i.status || i.status === "todo");
  const unreadCount = notifications.filter(n => n.unread).length;

  async function updateItemStatus(itemId: string, status: "todo" | "inprog" | "done") {
    const next = roadmapItems.map(i => i.id === itemId ? { ...i, status } : i);
    setRoadmapItems(next);
    try {
      await updateDoc(doc(db, "roadmaps", user!.uid), { items: next });
      const newPct = Math.round((next.filter(i => i.status === "done").length / next.length) * 100);
      await updateDoc(doc(db, "learners", user!.uid), { progress: newPct, currentItem: next.find(i => i.status === "inprog")?.title ?? "" });
    } catch (e) { console.error(e); }
    showToast("Progress updated!");
  }

  function markAllRead() { setNotifications(p => p.map(n => ({ ...n, unread: false }))); }

  async function handleSignOut() { await signOut(auth); router.push("/login"); }

  const STEPS_LABEL = ["Career Goal", "Your Skills", "Assessment"];
  const NAV: { section: string; items: { label: string; tab: "home" | "roadmap" | "mentor" | "notifs"; icon: string; badge?: number }[] }[] = [
    { section: "MY JOURNEY", items: [{ label: "Dashboard", tab: "home", icon: "ti-layout-dashboard" }, { label: "My Roadmap", tab: "roadmap", icon: "ti-map" }] },
    { section: "CONNECT", items: [{ label: "My Mentor", tab: "mentor", icon: "ti-user-star" }, { label: "Notifications", tab: "notifs", icon: "ti-bell", badge: unreadCount }] },
  ];

  // ── ONBOARDING ────────────────────────────────────────────────────────────
  if (screen === "onboarding") return (
    <div style={{ minHeight: "100vh", background: "var(--g50)", display: "flex", flexDirection: "column" }}>
      <div style={{ background: "var(--navy)", height: 54, display: "flex", alignItems: "center", padding: "0 28px", justifyContent: "space-between", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ width: 28, height: 28, background: "var(--gold)", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 14, fontWeight: 700, color: "var(--navy)" }}>M</div>
          <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 14, fontWeight: 700, color: "#fff" }}>MentorPath</div>
        </div>
        <div style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Step <b style={{ color: "var(--gold)" }}>{obStep}</b> of 3 — Getting to know you</div>
      </div>

      <div style={{ background: "var(--w)", borderBottom: "1px solid var(--g200)", height: 60, display: "flex", alignItems: "center", justifyContent: "center", gap: 0, flexShrink: 0 }}>
        {STEPS_LABEL.map((label, idx) => {
          const sn = idx + 1; const isA = obStep === sn; const isD = obStep > sn;
          return (
            <div key={label} style={{ display: "flex", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <div style={{ width: 26, height: 26, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, border: `2px solid ${isA ? "var(--navy)" : isD ? "var(--gold)" : "var(--g200)"}`, background: isA ? "var(--navy)" : isD ? "var(--gold)" : "var(--w)", color: isA ? "#fff" : isD ? "var(--navy)" : "var(--g400)" }}>
                  {isD ? <i className="ti ti-check" style={{ fontSize: 11 }} /> : sn}
                </div>
                <div style={{ fontSize: 11, fontWeight: isA ? 700 : 600, color: isA ? "var(--navy)" : isD ? "var(--gold-d)" : "var(--g400)", whiteSpace: "nowrap" }}>{label}</div>
              </div>
              {idx < 2 && <div style={{ width: 44, height: 2, background: isD ? "var(--gold)" : "var(--g200)", margin: "0 4px" }} />}
            </div>
          );
        })}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "22px 28px" }}>
        {obStep === 1 && (
          <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--r)", padding: "22px 24px", boxShadow: "var(--sh1)" }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: "var(--navy)", marginBottom: 6 }}>What's your career goal?</div>
            <div style={{ fontSize: 12.5, color: "var(--g500)", marginBottom: 16, lineHeight: 1.6 }}>Tell us where you want to go. Your mentor will use this to personalise your entire learning journey.</div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--g400)", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".5px" }}>Quick select</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 16 }}>
              {GOAL_EXAMPLES.map(g => (
                <div key={g} onClick={() => setGoal(g)} style={{ background: goal === g ? "var(--gold-p)" : "var(--g100)", border: `1.5px solid ${goal === g ? "var(--gold)" : "var(--g200)"}`, borderRadius: 20, padding: "5px 13px", fontSize: 12, color: goal === g ? "var(--navy)" : "var(--g600)", cursor: "pointer", fontWeight: goal === g ? 600 : 500 }}>
                  {g}
                </div>
              ))}
            </div>
            <label style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: "var(--g700)", marginBottom: 6 }}>Or write your own</label>
            <textarea value={goal} onChange={e => setGoal(e.target.value)} placeholder="e.g. I want to become a Product Manager at a tech company within 12 months..." style={{ width: "100%", minHeight: 90, padding: "12px 13px", border: `1.5px solid ${goal.trim() ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13.5, color: "var(--g900)", resize: "none", outline: "none", lineHeight: 1.6 }} />
            <div style={{ fontSize: 11.5, color: "var(--g400)", marginTop: 6, display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-lock" style={{ fontSize: 11 }} />Only visible to you and your assigned mentor</div>
          </div>
        )}

        {obStep === 2 && (
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: "var(--navy)", marginBottom: 6 }}>What skills do you already have?</div>
            <div style={{ fontSize: 12.5, color: "var(--g500)", marginBottom: 16, lineHeight: 1.6 }}>This helps your mentor understand your starting point and build the right roadmap.</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <input value={skillInput} onChange={e => setSkillInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addSkillManual(); }} placeholder="Type a skill and press Enter or Add..." style={{ flex: 1, padding: "9px 13px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13.5, color: "var(--g900)", outline: "none" }} onFocus={e => (e.target.style.borderColor = "var(--navy)")} onBlur={e => (e.target.style.borderColor = "var(--g200)")} />
              <button onClick={addSkillManual} style={{ padding: "9px 14px", background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-plus" />Add</button>
            </div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--g700)", marginBottom: 6 }}>Your skills <span style={{ color: "var(--g400)", fontWeight: 400 }}>({skills.size} added)</span></div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minHeight: 40, padding: "10px 12px", background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 14, alignContent: "flex-start" }}>
              {skills.size === 0 && <span style={{ fontSize: 12, color: "var(--g300)" }}>No skills added yet</span>}
              {Array.from(skills).map(s => (
                <div key={s} style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "var(--navy)", color: "var(--gold)", padding: "4px 10px", borderRadius: 20, fontSize: 12, fontWeight: 600 }}>
                  {s}<button onClick={() => toggleSkill(s)} style={{ background: "none", border: "none", color: "rgba(255,255,255,.5)", cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8 }}>Common skills — click to add</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {PRESET_SKILLS.map(s => (
                <div key={s} onClick={() => toggleSkill(s)} style={{ background: skills.has(s) ? "var(--navy)" : "var(--g100)", border: `1.5px solid ${skills.has(s) ? "var(--navy)" : "var(--g200)"}`, borderRadius: 20, padding: "5px 12px", fontSize: 12, color: skills.has(s) ? "var(--gold)" : "var(--g600)", cursor: "pointer", fontWeight: skills.has(s) ? 600 : 500 }}>
                  {s}
                </div>
              ))}
            </div>
          </div>
        )}

        {obStep === 3 && (
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: "var(--navy)", marginBottom: 6 }}>Assessment</div>
            <div style={{ fontSize: 12.5, color: "var(--g500)", marginBottom: 16, lineHeight: 1.6 }}>Answer honestly — there are no wrong answers. Your mentor uses these to design your roadmap.</div>
            {questions.map((q, qi) => {
              const answered = answers[q.id] !== undefined && answers[q.id] !== "";
              return (
                <div key={q.id} style={{ background: "var(--w)", border: `1.5px solid ${answered ? "var(--green)" : "var(--g200)"}`, borderRadius: "var(--rs)", padding: 16, marginBottom: 12, boxShadow: "var(--sh1)" }}>
                  <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 5, display: "flex", alignItems: "center", gap: 6 }}>
                    Q{qi + 1}
                    <span style={{ padding: "1px 7px", borderRadius: 4, fontSize: 10, fontWeight: 700, background: q.type === "mcq" ? "var(--infop)" : "var(--gold-p)", color: q.type === "mcq" ? "var(--info)" : "var(--am)" }}>{q.type === "mcq" ? "Multiple Choice" : "Written"}</span>
                    {answered && <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 700, color: "var(--green)", marginLeft: "auto" }}><i className="ti ti-check" />Answered</span>}
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--g900)", lineHeight: 1.5, marginBottom: 12 }}>{q.question}</div>
                  {q.type === "mcq" && q.choices && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                      {q.choices.map((ch, ci) => {
                        const chosen = answers[q.id] === ci;
                        return (
                          <div key={ci} onClick={() => setAnswer(q.id, ci)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", border: `1.5px solid ${chosen ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", cursor: "pointer", fontSize: 13, color: chosen ? "var(--navy)" : "var(--g700)", background: chosen ? "var(--infop)" : "transparent", fontWeight: chosen ? 700 : 500, userSelect: "none" }}>
                            <div style={{ width: 14, height: 14, border: `2px solid ${chosen ? "var(--navy)" : "var(--g300)"}`, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: chosen ? "var(--navy)" : "transparent" }}>
                              {chosen && <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#fff", display: "block" }} />}
                            </div>
                            <div style={{ width: 18, height: 18, borderRadius: 4, background: chosen ? "var(--navy)" : "var(--g200)", color: chosen ? "#fff" : "var(--g600)", fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                              {String.fromCharCode(65 + ci)}
                            </div>
                            {ch}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {q.type === "written" && (
                    <textarea value={(answers[q.id] as string) ?? ""} onChange={e => setAnswer(q.id, e.target.value)} placeholder="Write your answer here..." style={{ width: "100%", minHeight: 80, padding: "10px 12px", border: `1.5px solid ${answered ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13, color: "var(--g900)", resize: "vertical", outline: "none", lineHeight: 1.6 }} />
                  )}
                </div>
              );
            })}
            <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--r)", padding: "18px 20px", marginTop: 16, boxShadow: "var(--sh1)" }}>
              <div style={{ fontSize: 12.5, color: "var(--g500)", lineHeight: 1.65, marginBottom: 14 }}><i className="ti ti-info-circle" style={{ color: "var(--navy)" }} /> Once you submit, your goal, skills and assessment are sent to all available mentors. The first to connect will guide your journey.</div>
              <button onClick={submitOnboarding} disabled={submitting || !canAdvanceOb()} style={{ width: "100%", padding: 13, background: canAdvanceOb() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 15, fontWeight: 700, cursor: canAdvanceOb() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <i className="ti ti-send" />{submitting ? "Submitting…" : "Submit Everything & Find a Mentor"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div style={{ background: "var(--w)", borderTop: "1px solid var(--g200)", padding: "12px 28px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
        <div style={{ fontSize: 12, color: "var(--g400)" }}>Step <b style={{ color: "var(--navy)" }}>{obStep}</b> of <b style={{ color: "var(--navy)" }}>3</b></div>
        <div style={{ display: "flex", gap: 8 }}>
          {obStep > 1 && <button onClick={() => setObStep(s => s - 1)} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-arrow-left" style={{ fontSize: 13 }} />Back</button>}
          {obStep < 3 && <button onClick={() => canAdvanceOb() && setObStep(s => s + 1)} disabled={!canAdvanceOb()} style={{ background: canAdvanceOb() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: canAdvanceOb() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", gap: 5 }}>Next <i className="ti ti-arrow-right" style={{ fontSize: 13 }} /></button>}
        </div>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  // ── WAITING ───────────────────────────────────────────────────────────────
  if (screen === "waiting") return (
    <div style={{ minHeight: "100vh", background: "var(--g50)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 40, textAlign: "center" }}>
      <div style={{ width: 72, height: 72, background: "var(--gold-p)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18, boxShadow: "0 0 0 12px rgba(244,185,66,.1)" }}>
        <i className="ti ti-search" style={{ fontSize: 32, color: "var(--gold-d)" }} />
      </div>
      <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 22, fontWeight: 700, color: "var(--navy)", marginBottom: 10 }}>Finding your mentor...</div>
      <div style={{ fontSize: 13.5, color: "var(--g500)", maxWidth: 400, lineHeight: 1.7, marginBottom: 28 }}>Your assessment has been sent to all available mentors. The first one to connect will be assigned to your journey.</div>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 24px", boxShadow: "var(--sh1)", marginBottom: 22, maxWidth: 380, width: "100%", textAlign: "left" }}>
        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 10 }}>Your submission</div>
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)", marginBottom: 4 }}>{goal || "No goal set"}</div>
        <div style={{ fontSize: 12, color: "var(--g500)", marginBottom: 8 }}>{skills.size > 0 ? Array.from(skills).slice(0, 5).join(", ") : "No skills listed"}</div>
        <div style={{ fontSize: 12, color: "var(--green)", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-check" />Assessment submitted successfully</div>
      </div>
      <button onClick={handleSignOut} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "10px 22px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
        <i className="ti ti-logout" />Sign Out
      </button>
    </div>
  );

  // ── MAIN APP ──────────────────────────────────────────────────────────────
  const tabTitles: Record<string, string> = { home: "Dashboard", roadmap: "My Roadmap", mentor: "My Mentor", notifs: "Notifications" };
  const tabSubs: Record<string, string> = { home: `Welcome back, ${firstName}`, roadmap: "Track your learning progress", mentor: "Your assigned mentor", notifs: unreadCount > 0 ? `${unreadCount} unread` : "All caught up" };

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--g100)" }}>
      {/* Sidebar */}
      <aside style={{ width: 210, minHeight: "100vh", background: "var(--navy)", display: "flex", flexDirection: "column", flexShrink: 0, position: "fixed", inset: "0 auto 0 0", zIndex: 30, overflow: "hidden" }}>
        <div style={{ position: "absolute", bottom: -50, right: -40, width: 150, height: 150, background: "radial-gradient(circle,rgba(244,185,66,.09),transparent 65%)", pointerEvents: "none" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "17px 15px 13px", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
          <div style={{ width: 31, height: 31, background: "var(--gold)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 14, fontWeight: 700, color: "#fff" }}>MentorPath</div>
            <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: "var(--gold)", marginTop: 1 }}>My Learning</div>
          </div>
        </div>
        <nav style={{ flex: 1, padding: "11px 9px 0", position: "relative", zIndex: 1 }}>
          {NAV.map(({ section, items }) => (
            <div key={section}>
              <p style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", color: "rgba(255,255,255,.27)", padding: "0 8px", marginBottom: 3, marginTop: 13 }}>{section}</p>
              {items.map(({ label, tab, icon, badge }) => {
                const active = activeTab === tab;
                return (
                  <button key={tab} onClick={() => setActiveTab(tab)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "7.5px 9px", borderRadius: 6, marginBottom: 1, cursor: "pointer", fontSize: 12.5, fontWeight: active ? 700 : 500, background: active ? "var(--gold)" : "transparent", color: active ? "var(--navy)" : "rgba(255,255,255,.58)", border: "none", textAlign: "left", position: "relative" }}>
                    <i className={`ti ${icon}`} style={{ fontSize: 15 }} />{label}
                    {badge != null && badge > 0 && <span style={{ position: "absolute", right: 8, minWidth: 17, height: 17, background: active ? "var(--navy)" : "var(--red)", borderRadius: 9, fontSize: 9.5, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,.07)", marginTop: "auto", position: "relative", zIndex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--navy-m)", color: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700, flexShrink: 0 }}>{ini(fullName)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fullName}</div>
              <div style={{ fontSize: 10, color: "rgba(255,255,255,.38)" }}>Learner</div>
            </div>
            <button onClick={handleSignOut} title="Sign out" style={{ background: "none", border: "none", color: "rgba(255,255,255,.38)", cursor: "pointer", fontSize: 15, padding: 4 }}>
              <i className="ti ti-logout" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div style={{ marginLeft: 210, flex: 1, display: "flex", flexDirection: "column", minHeight: "100vh" }}>
        <div style={{ background: "var(--w)", borderBottom: "1px solid var(--g200)", padding: "0 20px", height: 54, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, boxShadow: "var(--sh1)", position: "sticky", top: 0, zIndex: 20 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{tabTitles[activeTab]}</div>
            <div style={{ fontSize: 11, color: "var(--g400)" }}>{tabSubs[activeTab]}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ background: "var(--g100)", border: "1px solid var(--g200)", borderRadius: 20, padding: "3px 10px", fontSize: 11, fontWeight: 600, color: "var(--g500)", display: "flex", alignItems: "center", gap: 4 }}>
              <i className="ti ti-calendar" style={{ fontSize: 11 }} />May 2026
            </div>
            <button onClick={() => setActiveTab("notifs")} style={{ position: "relative", width: 34, height: 34, background: "var(--gold-p)", border: "1.5px solid #f0d070", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <i className="ti ti-bell" style={{ fontSize: 16, color: "var(--am)" }} />
              {unreadCount > 0 && <div style={{ position: "absolute", top: 3, right: 3, width: 7, height: 7, background: "var(--red)", borderRadius: "50%", border: "1.5px solid var(--w)" }} />}
            </button>
          </div>
        </div>

        <div style={{ flex: 1, padding: 18, overflowY: "auto" }}>
          {/* HOME */}
          {activeTab === "home" && (
            <div>
              <div style={{ background: "linear-gradient(135deg,var(--navy),var(--navy-m))", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 14, marginBottom: 14, boxShadow: "var(--sh2)" }}>
                <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "var(--navy)", flexShrink: 0, border: "2px solid rgba(255,255,255,.2)" }}>
                  {learnerDoc?.mentorName ? ini(learnerDoc.mentorName) : "M"}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "rgba(255,255,255,.4)", marginBottom: 3 }}>Your Mentor</div>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: "#fff" }}>{learnerDoc?.mentorName ?? "—"}</div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.55)", marginTop: 2 }}>{learnerDoc?.mentorExpertise ?? ""}</div>
                  <div style={{ background: "var(--gold)", color: "var(--navy)", padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, marginTop: 6, display: "inline-block" }}>Connected</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)", marginBottom: 3 }}>Roadmap items</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "var(--gold)" }}>{totalItems}</div>
                </div>
              </div>

              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 18px", marginBottom: 14, boxShadow: "var(--sh1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Overall Progress</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--navy)" }}>{progressPct}%</div>
                </div>
                <div style={{ height: 10, background: "var(--g200)", borderRadius: 5, overflow: "hidden", marginBottom: 6 }}>
                  <div style={{ height: "100%", background: "linear-gradient(90deg,var(--navy),var(--gold))", borderRadius: 5, width: `${progressPct}%`, transition: "width .6s" }} />
                </div>
                <div style={{ fontSize: 11.5, color: "var(--g400)" }}>{doneCount} of {totalItems} resources completed</div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 11, marginBottom: 14 }}>
                {[{ icon: "ti-circle-check", n: doneCount, label: "Completed", color: "var(--green)" }, { icon: "ti-player-play", n: inprogCount, label: "In Progress", color: "var(--info)" }, { icon: "ti-hourglass", n: todoCount, label: "To Do", color: "var(--navy)" }].map(c => (
                  <div key={c.label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: 14, position: "relative", overflow: "hidden", boxShadow: "var(--sh1)" }}>
                    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "var(--gold)" }} />
                    <div style={{ width: 30, height: 30, background: "var(--gold-p)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}><i className={`ti ${c.icon}`} style={{ fontSize: 15, color: "var(--gold)" }} /></div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: c.color, lineHeight: 1, marginBottom: 2 }}>{c.n}</div>
                    <div style={{ fontSize: 11, color: "var(--g400)" }}>{c.label}</div>
                  </div>
                ))}
              </div>

              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14 }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Up Next</div>
                  <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>Continue where you left off</div>
                </div>
                {upNext ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 16px" }}>
                    <div style={{ width: 34, height: 34, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0, ...vaultIconStyle[upNext.type] }}>
                      <i className={`ti ${vaultIcon[upNext.type] ?? "ti-file"}`} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{upNext.title}</div>
                      {upNext.targetDate && <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 2 }}>Due: {upNext.targetDate}</div>}
                    </div>
                    <button onClick={() => { updateItemStatus(upNext.id, "inprog"); setActiveTab("roadmap"); }} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                      <i className="ti ti-player-play" style={{ fontSize: 13 }} />Start
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: 20, textAlign: "center", color: "var(--g400)", fontSize: 13 }}>
                    {totalItems === 0 ? "Your mentor hasn't set your roadmap yet." : "All items completed! Great work."}
                  </div>
                )}
              </div>

              {roadmap?.notes && (
                <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                  <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>Mentor's Guidance Note</div>
                  <div style={{ padding: "13px 16px", fontSize: 13, color: "var(--g700)", lineHeight: 1.75, fontStyle: "italic", background: "var(--gold-p)" }}>"{roadmap.notes}"</div>
                  <div style={{ padding: "8px 16px", borderTop: "1px solid var(--g100)", display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--g400)" }}>
                    <i className="ti ti-user-star" style={{ color: "var(--navy)" }} />{learnerDoc?.mentorName}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ROADMAP */}
          {activeTab === "roadmap" && (
            <div>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 18px", marginBottom: 14, boxShadow: "var(--sh1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Roadmap Progress</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--navy)" }}>{progressPct}%</div>
                </div>
                <div style={{ height: 10, background: "var(--g200)", borderRadius: 5, overflow: "hidden", marginBottom: 6 }}>
                  <div style={{ height: "100%", background: "linear-gradient(90deg,var(--navy),var(--gold))", borderRadius: 5, width: `${progressPct}%`, transition: "width .6s" }} />
                </div>
                <div style={{ fontSize: 11.5, color: "var(--g400)" }}>{doneCount} of {totalItems} completed · Update your status — your mentor tracks this live</div>
              </div>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Your Learning Roadmap</div>
                  <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>Update your status — your mentor tracks this live</div>
                </div>
                {roadmapItems.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 13 }}>Your mentor hasn't set your roadmap yet.</div>}
                {roadmapItems.map((item, i) => {
                  const ic = vaultIconStyle[item.type] ?? vaultIconStyle.link;
                  const status = item.status ?? "todo";
                  const sColors: Record<string, { border: string; color: string; bg: string }> = {
                    done: { border: "var(--green)", color: "var(--green)", bg: "var(--gp)" },
                    inprog: { border: "var(--info)", color: "var(--info)", bg: "var(--infop)" },
                    todo: { border: "var(--g300)", color: "var(--g500)", bg: "var(--w)" },
                  };
                  const sc = sColors[status] ?? sColors.todo;
                  return (
                    <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", borderBottom: i < roadmapItems.length - 1 ? "1px solid var(--g100)" : "none" }}>
                      <div style={{ width: 34, height: 34, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0, ...ic }}>
                        <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{item.title}</div>
                        <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 2, display: "flex", alignItems: "center", gap: 5 }}>
                          {item.meta && <span>{item.meta}</span>}
                          {item.targetDate && <><span>·</span><span>Due: {item.targetDate}</span></>}
                        </div>
                      </div>
                      <select value={status} onChange={e => updateItemStatus(item.id, e.target.value as "todo" | "inprog" | "done")} style={{ padding: "5px 9px", border: `1.5px solid ${sc.border}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 12, fontWeight: 600, color: sc.color, background: sc.bg, outline: "none", cursor: "pointer" }}>
                        <option value="todo">To Do</option>
                        <option value="inprog">In Progress</option>
                        <option value="done">Done ✓</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MENTOR */}
          {activeTab === "mentor" && (
            <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
              <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>My Mentor</div>
              <div style={{ padding: 20 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 18 }}>
                  <div style={{ width: 54, height: 54, borderRadius: "50%", background: "var(--navy)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700, color: "var(--gold)" }}>
                    {learnerDoc?.mentorName ? ini(learnerDoc.mentorName) : "M"}
                  </div>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)" }}>{learnerDoc?.mentorName ?? "—"}</div>
                    <div style={{ fontSize: 12.5, color: "var(--g500)", marginTop: 2 }}>{learnerDoc?.mentorExpertise ?? ""}</div>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9, fontSize: 10.5, fontWeight: 700, background: "var(--gp)", color: "var(--green)", marginTop: 5 }}>
                      <span style={{ width: 4, height: 4, borderRadius: "50%", background: "currentColor" }} />Active Mentor
                    </span>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 4 }}>Expertise</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)" }}>{learnerDoc?.mentorExpertise ?? "—"}</div>
                  </div>
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 4 }}>Career Goal</div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)" }}>{learnerDoc?.goal ?? "—"}</div>
                  </div>
                </div>
                {learnerDoc?.mentorFeedback && (
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 5 }}>Mentor's Feedback on Your Assessment</div>
                    <div style={{ fontSize: 13, color: "var(--g700)", lineHeight: 1.65, fontStyle: "italic" }}>"{learnerDoc.mentorFeedback}"</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* NOTIFICATIONS */}
          {activeTab === "notifs" && (
            <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--g900)" }}>Notifications</div>
                  <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 1 }}>{unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}</div>
                </div>
                {unreadCount > 0 && <button onClick={markAllRead} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Mark all read</button>}
              </div>
              {notifications.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 13 }}>No notifications yet</div>}
              {notifications.map((n, i) => (
                <div key={n.id} onClick={() => setNotifications(p => p.map(x => x.id === n.id ? { ...x, unread: false } : x))} style={{ display: "flex", gap: 11, padding: "13px 17px", borderBottom: i < notifications.length - 1 ? "1px solid var(--g100)" : "none", cursor: "pointer", background: n.unread ? "rgba(37,99,235,.04)" : "transparent" }}>
                  <div style={{ width: 34, height: 34, borderRadius: 8, background: n.iconBg, color: n.iconColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                    <i className={`ti ${n.icon}`} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g900)" }}>{n.title}</div>
                      {n.unread && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--info)", flexShrink: 0 }} />}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--g500)", marginTop: 3, lineHeight: 1.55 }}>{n.msg}</div>
                    <div style={{ fontSize: 11, color: "var(--g400)", marginTop: 5 }}>{n.time}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <Toast msg={toastMsg} visible={toastVisible} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
