/**
 * Full seed: creates Auth users + all Firestore collections needed by every dashboard.
 * Run after emulators are started: node scripts/seed-full.mjs
 *
 * Collections written:
 *   users, mentors, learners, questions, vault,
 *   pairs, activityLog, config/dashboardStats
 */

const AUTH_BASE = "http://localhost:9099";
const FS_BASE = "http://localhost:8080/v1/projects/mentorpath-dev/databases/(default)/documents";
const API_KEY = "fake-api-key";

// ─── helpers ─────────────────────────────────────────────────────────────────
function str(v) { return { stringValue: v }; }
function int(v) { return { integerValue: String(v) }; }
function bool(v) { return { booleanValue: v }; }
function arr(items) { return { arrayValue: { values: items } }; }
function strArr(list) { return arr(list.map(s => str(s))); }
function mapVal(fields) { return { mapValue: { fields } }; }

async function patchDoc(path, fields) {
  const res = await fetch(`${FS_BASE}/${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`PATCH ${path} failed: ${err}`);
  }
}

async function signUpOrIn(email, password) {
  const signUpRes = await fetch(
    `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) }
  );
  const up = await signUpRes.json();
  if (!up.error) return up.localId;

  const signInRes = await fetch(
    `${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) }
  );
  const inn = await signInRes.json();
  if (inn.error) throw new Error(inn.error.message);
  return inn.localId;
}

function log(msg) { process.stdout.write(`  ${msg}... `); }
function ok(extra = "") { console.log(`✓ ${extra}`); }

// ─── Auth + user profile data ─────────────────────────────────────────────────
const AUTH_USERS = [
  { email: "admin@mentorpath.com",   password: "Admin@123",   displayName: "Alex Admin",    role: "admin"   },
  { email: "schen@mentorpath.com",   password: "Mentor@123",  displayName: "Sarah Chen",    role: "mentor"  },
  { email: "rpatel@mentorpath.com",  password: "Mentor@123",  displayName: "Raj Patel",     role: "mentor"  },
  { email: "mlopez@mentorpath.com",  password: "Mentor@123",  displayName: "Maria Lopez",   role: "mentor"  },
  { email: "jwilson@mentorpath.com", password: "Mentor@123",  displayName: "James Wilson",  role: "mentor"  },
  { email: "akumar@mentorpath.com",  password: "Learner@123", displayName: "Aditya Kumar",  role: "learner" },
  { email: "psharma@mentorpath.com", password: "Learner@123", displayName: "Priya Sharma",  role: "learner" },
  { email: "tbrown@mentorpath.com",  password: "Learner@123", displayName: "Tom Brown",     role: "learner" },
  { email: "asingh@mentorpath.com",  password: "Learner@123", displayName: "Ananya Singh",  role: "learner" },
  { email: "cmendez@mentorpath.com", password: "Learner@123", displayName: "Carlos Mendez", role: "learner" },
];

// ─── Mentors collection ───────────────────────────────────────────────────────
// uid set after auth creation, then indexed by username
const MENTOR_DATA = [
  { username: "schen",   firstName: "Sarah",  lastName: "Chen",    email: "schen@mentorpath.com",   expertise: "Product Management", bio: "Senior PM at a Series-B startup. 8 years helping teams ship great products.", learnerCount: 3, status: "active"   },
  { username: "rpatel",  firstName: "Raj",    lastName: "Patel",   email: "rpatel@mentorpath.com",  expertise: "Data Science",       bio: "Data Science lead. Passionate about making data accessible to everyone.",     learnerCount: 2, status: "active"   },
  { username: "mlopez",  firstName: "Maria",  lastName: "Lopez",   email: "mlopez@mentorpath.com",  expertise: "UX Design",          bio: "UX Designer with a background in cognitive psychology and user research.",    learnerCount: 1, status: "active"   },
  { username: "jwilson", firstName: "James",  lastName: "Wilson",  email: "jwilson@mentorpath.com", expertise: "Business Analysis",  bio: "Business Analyst with 12 years in financial services and consultancy.",      learnerCount: 0, status: "inactive" },
];

// ─── Learners collection ──────────────────────────────────────────────────────
// mentorUid set dynamically after auth
const LEARNER_DATA = [
  { username: "akumar",  firstName: "Aditya",  lastName: "Kumar",  email: "akumar@mentorpath.com",  goal: "Become a Product Manager",    mentorUsername: "schen",  skills: ["Business Analysis","Agile","Java","SQL","Stakeholder Mgmt"], status: "roadmap",           progress: 65, onboardingComplete: true, assessmentSubmitted: true, mentorExpertise: "Product Management", mentorFeedback: "Aditya has a strong technical foundation. Key focus areas: stakeholder communication and product strategy. Written responses show great self-awareness — ready to dive in." },
  { username: "psharma", firstName: "Priya",   lastName: "Sharma", email: "psharma@mentorpath.com", goal: "Become a Data Analyst",        mentorUsername: "rpatel", skills: ["Python","Excel","SQL","Statistics"],                         status: "roadmap",           progress: 40, onboardingComplete: true, assessmentSubmitted: true, mentorExpertise: "Data Science",       mentorFeedback: "Strong analytical mindset. Needs to focus on visualization and communication of insights." },
  { username: "tbrown",  firstName: "Tom",     lastName: "Brown",  email: "tbrown@mentorpath.com",  goal: "Become a UX Designer",         mentorUsername: null,     skills: ["Figma","HTML","CSS"],                                        status: "awaiting-mentor",   progress: 0,  onboardingComplete: true, assessmentSubmitted: true, mentorExpertise: null, mentorFeedback: null },
  { username: "asingh",  firstName: "Ananya",  lastName: "Singh",  email: "asingh@mentorpath.com",  goal: "Become a Business Analyst",    mentorUsername: "schen",  skills: ["Excel","SQL","JIRA","Tableau","Stakeholder Mgmt"],           status: "completed",         progress: 100, onboardingComplete: true, assessmentSubmitted: true, mentorExpertise: "Product Management", mentorFeedback: "Exceptional performance. Ready for the next step." },
  { username: "cmendez", firstName: "Carlos",  lastName: "Mendez", email: "cmendez@mentorpath.com", goal: "Become a Product Manager",     mentorUsername: null,     skills: [],                                                            status: "awaiting-mentor",   progress: 0,  onboardingComplete: false, assessmentSubmitted: false, mentorExpertise: null, mentorFeedback: null },
];

// ─── Questions ────────────────────────────────────────────────────────────────
const QUESTIONS = [
  { id: "q1", type: "mcq",     question: "How many years of work experience do you have?",       choices: ["Less than 1 year","1–3 years","3–6 years","6+ years"], correctIndex: 1, order: 1 },
  { id: "q2", type: "written", question: "Describe your biggest professional challenge and how you overcame it.",                                                                          order: 2 },
  { id: "q3", type: "mcq",     question: "What is your preferred learning style?",               choices: ["Video courses","Reading articles","Hands-on projects","Live mentoring"], correctIndex: 2, order: 3 },
  { id: "q4", type: "written", question: "What specific skills do you want to fill through this mentoring journey?",                                                                      order: 4 },
  { id: "q5", type: "mcq",     question: "How much time can you dedicate to learning each week?",choices: ["1–2 hours","3–5 hours","6–10 hours","10+ hours"], correctIndex: 1, order: 5 },
  { id: "q6", type: "mcq",     question: "What best describes your current role?",               choices: ["Student / Fresh Graduate","Individual Contributor","Team Lead","Manager+"], correctIndex: 1, order: 6 },
  { id: "q7", type: "written", question: "Where do you see yourself in 5 years?",                                                                                                        order: 7 },
  { id: "q8", type: "written", question: "Which tools or technologies are you most keen to learn?",                                                                                      order: 8 },
];

// ─── Vault ────────────────────────────────────────────────────────────────────
const VAULT_ITEMS = [
  { id: "v1", type: "video",   title: "Intro to Product Management",       meta: "45 min",   url: "https://youtube.com", active: true,  order: 1 },
  { id: "v2", type: "video",   title: "Agile & Scrum Fundamentals",        meta: "1h 20min", url: "https://youtube.com", active: true,  order: 2 },
  { id: "v3", type: "video",   title: "Data Science for Beginners",        meta: "55 min",   url: "https://youtube.com", active: true,  order: 3 },
  { id: "l1", type: "link",    title: "PM Fundamentals — Medium",          meta: "Medium",   url: "https://medium.com",  active: true,  order: 4 },
  { id: "l2", type: "link",    title: "Data Science Roadmap 2026",         meta: "Towards DS",url: "https://towardsdatascience.com", active: true, order: 5 },
  { id: "l3", type: "link",    title: "UX Design Principles",              meta: "NN/g",     url: "https://nngroup.com", active: true,  order: 6 },
  { id: "p1", type: "pdf",     title: "Career Transition Guide",           meta: "2.4 MB",   url: "",                    active: true,  order: 7 },
  { id: "p2", type: "pdf",     title: "Interview Preparation Handbook",    meta: "1.8 MB",   url: "",                    active: true,  order: 8 },
  { id: "a1", type: "article", title: "From Engineer to PM: A Real Story", meta: "Mar 2026", url: "",                    active: true,  order: 9 },
  { id: "a2", type: "article", title: "How to Ace the BA Interview",       meta: "Apr 2026", url: "",                    active: false, order: 10 },
];

// ─── Pairs (for admin dashboard overview) ─────────────────────────────────────
const PAIRS = [
  { id: "pair_1", learnerName: "Aditya Kumar",  initials: "AK", avatarColor: "#1E3A5F", goal: "Product Manager",   mentorName: "Sarah Chen", progress: 65,  status: "Active",  order: 1 },
  { id: "pair_2", learnerName: "Priya Sharma",  initials: "PS", avatarColor: "#1B6B5E", goal: "Data Analyst",      mentorName: "Raj Patel",  progress: 40,  status: "Active",  order: 2 },
  { id: "pair_3", learnerName: "Ananya Singh",  initials: "AS", avatarColor: "#6B3FA0", goal: "Business Analyst",  mentorName: "Sarah Chen", progress: 100, status: "Active",  order: 3 },
  { id: "pair_4", learnerName: "Tom Brown",     initials: "TB", avatarColor: "#2E3E5C", goal: "UX Designer",       mentorName: "Unassigned", progress: 0,   status: "Pending", order: 4 },
];

// ─── Activity log ─────────────────────────────────────────────────────────────
const ACTIVITY = [
  { id: "act_1", text: "Ananya Singh completed all roadmap items", timeAgo: "2 hours ago", dotColor: "#22C55E", order: 1 },
  { id: "act_2", text: "Tom Brown submitted assessment",           timeAgo: "5 hours ago", dotColor: "#F4B942", order: 2 },
  { id: "act_3", text: "Sarah Chen connected with Aditya Kumar",  timeAgo: "Yesterday",   dotColor: "#3B82F6", order: 3 },
  { id: "act_4", text: "James Wilson deactivated",                timeAgo: "3 days ago",  dotColor: "#9CA3AF", order: 4 },
  { id: "act_5", text: "2 vault articles published",              timeAgo: "4 days ago",  dotColor: "#22C55E", order: 5 },
];

// ─── Main ─────────────────────────────────────────────────────────────────────
async function seed() {
  console.log("╔══════════════════════════════════════╗");
  console.log("║   MentorPath Full Emulator Seed      ║");
  console.log("╚══════════════════════════════════════╝\n");

  // 1. Create Auth users + user profiles
  console.log("── Auth + users collection ──────────────");
  const uidMap = {}; // email → uid

  for (const u of AUTH_USERS) {
    log(`${u.email} (${u.role})`);
    try {
      const uid = await signUpOrIn(u.email, u.password);
      uidMap[u.email] = uid;
      await patchDoc(`users/${uid}`, {
        email: str(u.email), displayName: str(u.displayName), role: str(u.role),
      });
      ok(`uid=${uid}`);
    } catch (e) {
      console.log(`✗  ${e.message}`);
    }
  }

  // Build username→uid maps
  const mentorUidMap = {}; // username → uid
  for (const m of MENTOR_DATA) {
    const uid = uidMap[m.email];
    if (uid) mentorUidMap[m.username] = uid;
  }
  const learnerUidMap = {}; // username → uid
  for (const l of LEARNER_DATA) {
    const uid = uidMap[l.email];
    if (uid) learnerUidMap[l.username] = uid;
  }

  // 2. Mentors collection
  console.log("\n── mentors collection ───────────────────");
  for (const m of MENTOR_DATA) {
    const uid = mentorUidMap[m.username];
    if (!uid) { console.log(`  ✗ no uid for ${m.username}`); continue; }
    log(`mentors/${uid} (${m.username})`);
    await patchDoc(`mentors/${uid}`, {
      firstName: str(m.firstName), lastName: str(m.lastName),
      username: str(m.username), email: str(m.email),
      expertise: str(m.expertise), bio: str(m.bio),
      learnerCount: int(m.learnerCount), status: str(m.status),
    });
    ok();
  }

  // 3. Learners collection
  console.log("\n── learners collection ──────────────────");
  for (const l of LEARNER_DATA) {
    const uid = learnerUidMap[l.username];
    if (!uid) { console.log(`  ✗ no uid for ${l.username}`); continue; }
    log(`learners/${uid} (${l.username})`);

    const mentorUid = l.mentorUsername ? mentorUidMap[l.mentorUsername] : null;
    const mentorItem = l.mentorUsername ? MENTOR_DATA.find(m => m.username === l.mentorUsername) : null;

    const fields = {
      firstName: str(l.firstName), lastName: str(l.lastName),
      username: str(l.username), email: str(l.email),
      goal: str(l.goal || ""),
      skills: strArr(l.skills),
      status: str(l.status), progress: int(l.progress),
      onboardingComplete: bool(l.onboardingComplete),
      assessmentSubmitted: bool(l.assessmentSubmitted),
    };
    if (mentorUid) fields.mentorId = str(mentorUid);
    if (mentorItem) {
      fields.mentorName = str(`${mentorItem.firstName} ${mentorItem.lastName}`);
      fields.mentorExpertise = str(mentorItem.expertise);
    }
    if (l.mentorFeedback) fields.mentorFeedback = str(l.mentorFeedback);
    if (l.status === "roadmap") fields.currentItem = str("Intro to Product Management");

    await patchDoc(`learners/${uid}`, fields);
    ok();
  }

  // 4. Questions
  console.log("\n── questions collection ─────────────────");
  for (const q of QUESTIONS) {
    log(`questions/${q.id}`);
    const fields = {
      type: str(q.type), question: str(q.question), order: int(q.order),
    };
    if (q.choices) fields.choices = strArr(q.choices);
    if (q.correctIndex !== undefined) fields.correctIndex = int(q.correctIndex);
    await patchDoc(`questions/${q.id}`, fields);
    ok();
  }

  // 5. Vault
  console.log("\n── vault collection ─────────────────────");
  for (const v of VAULT_ITEMS) {
    log(`vault/${v.id}`);
    await patchDoc(`vault/${v.id}`, {
      type: str(v.type), title: str(v.title),
      meta: str(v.meta || ""), url: str(v.url || ""),
      active: bool(v.active), order: int(v.order),
    });
    ok();
  }

  // 6. Roadmap for Aditya (uid lookup by email)
  console.log("\n── roadmaps (Aditya Kumar sample) ──────");
  const adityaUid = learnerUidMap["akumar"];
  const schenUid = mentorUidMap["schen"];
  if (adityaUid) {
    log(`roadmaps/${adityaUid}`);
    // Can't write nested arrays easily via REST — write as a stringified array
    // Instead write individual roadmap items as sub-fields
    const roadmapItems = [
      { id: "rm1", title: "Intro to Product Management", type: "video", vaultId: "v1", targetDate: "2026-06-15", status: "inprog" },
      { id: "rm2", title: "PM Fundamentals — Medium", type: "link", vaultId: "l1", targetDate: "2026-06-22", status: "todo" },
      { id: "rm3", title: "Career Transition Guide", type: "pdf", vaultId: "p1", targetDate: "2026-07-05", status: "todo" },
      { id: "rm4", title: "From Engineer to PM: A Real Story", type: "article", vaultId: "a1", targetDate: "2026-07-15", status: "todo" },
    ];
    await patchDoc(`roadmaps/${adityaUid}`, {
      learnerId: str(adityaUid),
      learnerName: str("Aditya Kumar"),
      mentorId: str(schenUid || ""),
      mentorName: str("Sarah Chen"),
      feedback: str("Aditya has a strong technical foundation. Key focus areas: stakeholder communication and product strategy thinking."),
      notes: str("Start with the PM video first — it covers the core concepts. Read the Medium article next to reinforce them. Complete the PDF workbook as a self-assessment. Aim to finish everything within 6 weeks."),
      targetDate: str("2026-08-01"),
      status: str("active"),
      items: arr(roadmapItems.map(item => mapVal({
        id: str(item.id), title: str(item.title), type: str(item.type),
        vaultId: str(item.vaultId), targetDate: str(item.targetDate), status: str(item.status),
      }))),
    });
    ok("(feedback + notes + 4 items written)");
  }

  // 7. Pairs
  console.log("\n── pairs collection ─────────────────────");
  for (const p of PAIRS) {
    log(`pairs/${p.id}`);
    await patchDoc(`pairs/${p.id}`, {
      learnerName: str(p.learnerName), initials: str(p.initials),
      avatarColor: str(p.avatarColor), goal: str(p.goal),
      mentorName: str(p.mentorName), progress: int(p.progress),
      status: str(p.status), order: int(p.order),
    });
    ok();
  }

  // 8. Activity log
  console.log("\n── activityLog collection ───────────────");
  for (const a of ACTIVITY) {
    log(`activityLog/${a.id}`);
    await patchDoc(`activityLog/${a.id}`, {
      text: str(a.text), timeAgo: str(a.timeAgo), dotColor: str(a.dotColor), order: int(a.order),
    });
    ok();
  }

  // 9. Dashboard stats
  console.log("\n── config/dashboardStats ────────────────");
  log("config/dashboardStats");
  await patchDoc("config/dashboardStats", {
    totalMentors: int(4), totalLearners: int(5), activePairs: int(3), pendingReview: int(1),
    mentorsDelta: str("+1 this month"), learnersDelta: str("+2 this month"),
    activePairsNote: str("1 awaiting match"), pendingNote: str("Awaiting mentor"),
  });
  ok();

  console.log("\n╔══════════════════════════════════════╗");
  console.log("║   Seed complete!                     ║");
  console.log("║                                      ║");
  console.log("║   Admin:   admin@mentorpath.com      ║");
  console.log("║            Admin@123                 ║");
  console.log("║                                      ║");
  console.log("║   Mentor:  schen@mentorpath.com      ║");
  console.log("║   (or username: schen)  Mentor@123   ║");
  console.log("║                                      ║");
  console.log("║   Learner: akumar@mentorpath.com     ║");
  console.log("║   (or username: akumar) Learner@123  ║");
  console.log("╚══════════════════════════════════════╝");
}

seed().catch(e => { console.error("\nSeed failed:", e); process.exit(1); });
