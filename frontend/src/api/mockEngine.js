import { localGetSessionDetail } from './workspaceStore.js';

const MAX_STEPS = 4;

const SCENARIOS = {
  career: {
    track: 'Career Decision',
    steps: [
      {
        dimension: 'Time Horizon',
        question:
          'Picture yourself 18 months from now: what kind of day-to-day growth would make you feel proud of your choice—shipping real products on a team, or diving deep into research and theory?',
      },
      {
        dimension: 'Core Trade-offs',
        question:
          'If you had to choose today, what feels harder to give up: immediate income and momentum, or deeper academic specialization?',
      },
      {
        dimension: 'Hidden Assumptions',
        question:
          'Is there a belief driving this urgency—like feeling you will "fall behind" if you take one path first—and what evidence actually supports or challenges it?',
      },
      {
        dimension: 'Reversibility & Test',
        question:
          'Which option is harder to revisit in two years, and what small 2-week experiment could let you test your readiness for the other before committing?',
      },
    ],
    buildBrief: (history) => {
      const opening = history[0] || 'choosing between full-time work and a master’s degree';
      const nuance = history[history.length - 1];
      return {
        goal: `Make a deliberate, low-regret decision on ${opening.replace(/\.$/, '').toLowerCase()} aligned with where you want real leverage in 18–24 months.`,
        tension:
          nuance && history.length > 1
            ? `Balancing immediate career momentum and financial independence against deeper specialization—especially given your reflection: "${truncate(nuance, 110)}".`
            : 'Balancing immediate financial independence and industry momentum against structured depth and long-term specialization.',
        recommendedPath:
          'Commit to a 14-day comparison sprint anchored on your 18-month non-negotiables—favoring the path that keeps your longer-term optionality open without straining your financial runway.',
        nextSteps: [
          'Write down your top 2 non-negotiables for the next 18 months (e.g., income floor, technical depth, mentorship) and score both paths against them.',
          'Have two 20-minute informational chats: one with someone 2 years into the job you want, and one with a current master’s student in your target program.',
          'Set a 14-day decision deadline and treat your first choice as a 2-year chapter—not a permanent lock-in.',
        ],
        comparison: [
          {
            option: 'Take Full-Time Job',
            upside: 'Immediate salary, real production experience, and financial runway.',
            tradeOff: 'Less structured academic depth and harder to pause work later.',
            bestWhen: 'Financial stability or hands-on team momentum is your top priority right now.',
          },
          {
            option: 'Pursue Master’s Degree',
            upside: 'Focused AI specialization, research network, and structured learning.',
            tradeOff: 'Tuition cost, delayed income, and 1–2 years out of full-time industry.',
            bestWhen: 'You have financial runway and need formal specialization for your target role.',
          },
        ],
      };
    },
  },
  project: {
    track: 'Project Choice',
    steps: [
      {
        dimension: 'Intrinsic Pull',
        question:
          'Between the two ideas, which one would you still want to tinker with on a Sunday afternoon even if no grade or demo day depended on it?',
      },
      {
        dimension: 'Execution Risk',
        question:
          'Where is the single biggest technical or scope unknown in each idea—and which risk are you more excited to debug when things break in week six?',
      },
      {
        dimension: 'Audience & Proof',
        question:
          'Who is the real user or reviewer at the end of the semester, and which project tells a clearer story of the skills you want to be hired or remembered for?',
      },
      {
        dimension: 'Scope Cut',
        question:
          'If you had to ship a working, end-to-end version of your favorite contender in just 10 days, what core feature would survive—and does that core still excite you?',
      },
    ],
    buildBrief: (history) => {
      const nuance = history[history.length - 1];
      return {
        goal: 'Commit to one high-conviction final-semester project with a clear story and shippable scope.',
        tension:
          nuance && history.length > 1
            ? `Choosing between ambition and reliable execution, shaped by your point: "${truncate(nuance, 110)}".`
            : 'Pull between the novelty/ambition of one concept and the clarity/shippability of the other under semester deadlines.',
        recommendedPath:
          'Run a 48-hour steel-thread spike on the riskiest assumption in your top idea; if it clicks, lock a tight 3-flow v1 scope and ship it cleanly.',
        nextSteps: [
          'Spend 48 hours building a "steel-thread" prototype of the riskiest assumption in your top contender—no UI polish, just proof it works.',
          'Define a strict v1 milestone (3 core user flows max) and move every extra idea into a "Post-Demo Backlog".',
          'Pitch the 3-sentence problem, user, and outcome to a mentor or teammate; lock the choice once someone outside your head reflects it back clearly.',
        ],
        comparison: [
          {
            option: 'Ambitious / Novel Concept',
            upside: 'Stands out at demo day and stretches your technical depth.',
            tradeOff: 'Higher risk of scope creep or hitting unknown blockers mid-semester.',
            bestWhen: 'You can validate the riskiest technical assumption within 48 hours.',
          },
          {
            option: 'Focused / Shippable Concept',
            upside: 'Clearer user value and high confidence of finishing a polished v1 on time.',
            tradeOff: 'Feels less flashy if you crave a bigger technical leap.',
            bestWhen: 'Reliable delivery and a clean portfolio story matter most this term.',
          },
        ],
      };
    },
  },
  burnout: {
    track: 'Burnout & Balance',
    steps: [
      {
        dimension: 'Energy Audit',
        question:
          'Looking at your last week, which specific commitment drained your energy the fastest—and was it the workload itself, or the guilt of switching between too many unfinished things?',
      },
      {
        dimension: 'Core Obligation',
        question:
          'If you had to protect your grades and health first for the next 30 days, what is the one side project or activity you would pause without catastrophic consequences?',
      },
      {
        dimension: 'Identity & Pressure',
        question:
          'What are you afraid will happen if you slow down on side projects right now—and whose standard is actually setting that pace?',
      },
      {
        dimension: 'Sustainable Rhythm',
        question:
          'What would a genuinely sustainable week look like where you finish college work on time, protect real rest, and still touch one creative spark without dread?',
      },
    ],
    buildBrief: (history) => {
      const nuance = history[history.length - 1];
      return {
        goal: 'Restore baseline energy while making calm, sustainable progress on college priorities and one chosen creative outlet.',
        tension:
          nuance && history.length > 1
            ? `Internal drive to keep building alongside finite bandwidth—highlighted by: "${truncate(nuance, 110)}".`
            : 'Fear of losing momentum on side projects colliding with genuine cognitive and physical exhaustion from carrying too many active fronts.',
        recommendedPath:
          'Adopt a 14-day Single-Thread Rule: protect coursework and recovery first, pause secondary side projects guilt-free, and cap creative building to one bounded weekly block.',
        nextSteps: [
          'Declare a 14-day "Single-Thread Rule": keep college essentials active, pause all but ONE side project, and archive the rest guilt-free.',
          'Block two protected, zero-screen recovery windows this week before scheduling any project sprint hours.',
          'Replace open-ended daily hustle with a fixed 3-hour weekly builder block so progress stays bounded and restorative.',
        ],
        comparison: [],
      };
    },
  },
  general: {
    track: 'Personal Clarity',
    steps: [
      {
        dimension: 'Problem Framing',
        question:
          'If you stripped away outside expectations for a moment, what is the core outcome you are truly hoping to protect or move toward here?',
      },
      {
        dimension: 'Core Trade-offs',
        question:
          'Every real dilemma has a hidden price. What are you currently trying to keep both of—and which sacrifice feels most honest right now?',
      },
      {
        dimension: 'Constraint Check',
        question:
          'What constraint in this situation is genuinely fixed (time, money, commitments), and what constraint might just be an assumption you haven’t tested yet?',
      },
      {
        dimension: 'Decisive Signal',
        question:
          'If you treated your next move as a low-stakes experiment rather than a final verdict, what one small action this week would give you real clarity?',
      },
    ],
    buildBrief: (history) => {
      const opening = history[0] || 'your current crossroads';
      const nuance = history[history.length - 1];
      return {
        goal: `Gain clear direction on: "${truncate(opening, 95)}" without getting stuck in circular overthinking.`,
        tension:
          nuance && history.length > 1
            ? `Weighing competing priorities and uncertainty, centered on: "${truncate(nuance, 110)}".`
            : 'Desire for certainty before acting versus the reality that clarity usually comes from a small, concrete test.',
        recommendedPath:
          'Stop trying to solve the entire decision abstractly—design a single 48-hour micro-experiment around your biggest unknown and let real feedback guide your next step.',
        nextSteps: [
          'Write down the two realistic options side by side and circle the single biggest unknown holding you back from choosing.',
          'Design one 48-hour micro-experiment (a conversation, prototype, or boundary trial) to test that unknown directly.',
          'Set a clear check-in date on your calendar to review what you learned and commit to the next 30-day chapter.',
        ],
        comparison: [],
      };
    },
  },
};

const sessions = new Map();

function truncate(text, maxLen) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function detectScenarioKey(message) {
  const lower = message.toLowerCase();
  if (
    lower.includes('master') ||
    lower.includes('job') ||
    lower.includes('career') ||
    lower.includes('offer') ||
    lower.includes('salary') ||
    lower.includes('grad')
  ) {
    return 'career';
  }
  if (
    lower.includes('project') &&
    (lower.includes('two') || lower.includes('idea') || lower.includes('semester') || lower.includes('build'))
  ) {
    return 'project';
  }
  if (
    lower.includes('burn') ||
    lower.includes('tired') ||
    lower.includes('exhaust') ||
    lower.includes('balanc') ||
    lower.includes('overwhelm') ||
    lower.includes('side project')
  ) {
    return 'burnout';
  }
  return 'general';
}

export async function runMockChat({
  sessionId,
  userMessage,
  forceSummary = false,
  rewindToTurn,
}) {
  // Simulate realistic coach thinking latency
  await new Promise((resolve) => setTimeout(resolve, 550));

  let session = sessions.get(sessionId);
  const trimmed = (userMessage || '').trim();

  if (session && typeof rewindToTurn === 'number' && rewindToTurn >= 0) {
    session.history = session.history.slice(0, rewindToTurn);
    session.step = rewindToTurn;
    if (rewindToTurn === 0 && trimmed) {
      const key = detectScenarioKey(trimmed);
      session.key = key;
      session.scenario = SCENARIOS[key];
    }
  }

  if (!session) {
    const persisted = localGetSessionDetail(sessionId);
    if (persisted && Array.isArray(persisted.messages) && persisted.messages.length > 0) {
      const userHistory = persisted.messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content);
      const key = detectScenarioKey(userHistory[0] || trimmed);
      session = {
        key,
        scenario: SCENARIOS[key],
        step: Number(persisted.step || userHistory.length || 0),
        history: userHistory,
      };
      sessions.set(sessionId, session);
    }
  }

  if (!session) {
    const key = detectScenarioKey(trimmed);
    session = {
      key,
      scenario: SCENARIOS[key],
      step: 0,
      history: [],
    };
    sessions.set(sessionId, session);
  }

  if (trimmed && !forceSummary) {
    session.history.push(trimmed);
  } else if (trimmed && forceSummary && session.history.length === 0) {
    session.history.push(trimmed);
  }

  const { scenario } = session;

  if (forceSummary || session.step >= MAX_STEPS) {
    const currentStep = Math.max(1, Math.min(session.step || 1, MAX_STEPS));
    return {
      track: scenario.track,
      step: forceSummary ? currentStep : MAX_STEPS,
      maxSteps: MAX_STEPS,
      dimension: 'Clarity Brief',
      isComplete: true,
      botMessage:
        'Here is your distilled Clarity Brief based on what we uncovered together. Use these next steps to turn reflection into momentum.',
      clarityBrief: scenario.buildBrief(session.history),
    };
  }

  session.step += 1;
  const stepData = scenario.steps[session.step - 1];

  return {
    track: scenario.track,
    step: session.step,
    maxSteps: MAX_STEPS,
    dimension: stepData.dimension,
    isComplete: false,
    botMessage: stepData.question,
    clarityBrief: null,
  };
}

export function resetMockSession(sessionId) {
  if (sessionId) {
    sessions.delete(sessionId);
  }
}
