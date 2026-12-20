const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const { randomEloForLevel } = require('../bankConfig');

const NAME_GROUPS = [
  ['Aarav', 'Bhavya', 'Chirag', 'Diya', 'Eshan', 'Farah', 'Gaurav', 'Hina'],
  ['Karan', 'Lata', 'Manav', 'Neha', 'Omkar', 'Pooja', 'Qasim', 'Ritu'],
  ['Ananya', 'Bharat', 'Chetna', 'Dev', 'Ekta', 'Faisal', 'Gita', 'Harsh'],
  ['Maya', 'Neil', 'Omar', 'Priya', 'Qadir', 'Rhea', 'Siddharth', 'Tara'],
  ['Rohan', 'Sneha', 'Tanvi', 'Uday', 'Varun', 'Wamiqa', 'Yusuf', 'Zara'],
  ['Kabir', 'Meera', 'Nikhil', 'Ojas', 'Pranav', 'Radhika', 'Samar', 'Trisha'],
  ['Arjun', 'Bina', 'Chaitanya', 'Deepa', 'Eklavya', 'Falguni', 'Gopal', 'Heena'],
];

const ROW_CONTEXTS = [
  'are seated in a straight line facing North',
  'are standing in a single row at an auditorium facing North',
  'sit side-by-side along a seminar bench facing North',
  'are arranged in a linear queue at a registration desk facing North',
];

const ORDER_CONTEXTS = [
  { noun: 'scored higher than', superMax: 'highest', superMin: 'lowest', intro: 'compared their scores in an aptitude mock test (all distinct scores)' },
  { noun: 'is taller than', superMax: 'tallest', superMin: 'shortest', intro: 'stood in order of height (all distinct heights)' },
  { noun: 'is older than', superMax: 'oldest', superMin: 'youngest', intro: 'recorded their ages in a family reunion (all distinct ages)' },
  { noun: 'finished before', superMax: 'first', superMin: 'last', intro: 'completed a timed puzzle sprint (no ties in finish order)' },
];

function shuffle(arr, rng = Math.random) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pickRandom(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Generate all permutations of [0..n-1] (with fixed 0 at index 0 when circular).
 */
function generatePerms(n, isCircular) {
  const rest = [];
  for (let i = isCircular ? 1 : 0; i < n; i++) rest.push(i);
  const results = [];

  function backtrack(prefix, pool) {
    if (pool.length === 0) {
      results.push(isCircular ? [0, ...prefix] : prefix);
      return;
    }
    for (let i = 0; i < pool.length; i++) {
      const nextPool = pool.slice(0, i).concat(pool.slice(i + 1));
      backtrack([...prefix, pool[i]], nextPool);
    }
  }
  backtrack([], rest);
  return results;
}

function seatIndex(perm, personIdx) {
  return perm.indexOf(personIdx);
}

/**
 * Reduce a set of candidate clues to a minimal unique set guaranteeing exactly 1 valid arrangement.
 */
function synthesizeUniquePuzzle(n, isCircular, buildCandidateClues, rng) {
  const allPerms = generatePerms(n, isCircular);

  for (let attempt = 0; attempt < 25; attempt++) {
    const targetOrder = isCircular
      ? [0, ...shuffle(Array.from({ length: n - 1 }, (_, i) => i + 1), rng)]
      : shuffle(Array.from({ length: n }, (_, i) => i), rng);

    const candidates = shuffle(buildCandidateClues(targetOrder, n), rng);
    const chosenClues = [];
    let surviving = allPerms;

    for (const clue of candidates) {
      const filtered = surviving.filter((p) => clue.test(p, n));
      if (filtered.length < surviving.length) {
        chosenClues.push(clue);
        surviving = filtered;
        if (surviving.length === 1) break;
      }
    }

    if (surviving.length === 1) {
      // Prune any earlier clue that became redundant after later clues were added
      const minimal = [];
      for (let i = 0; i < chosenClues.length; i++) {
        const without = chosenClues.filter((_, idx) => idx !== i);
        const testPool = allPerms.filter((p) => without.every((c) => c.test(p, n)));
        if (testPool.length > 1) {
          minimal.push(chosenClues[i]);
        } else {
          // Keep permanently removed from chosenClues so subsequent checks build on actual remaining set
          chosenClues.splice(i, 1);
          i--;
        }
      }
      return { targetOrder, clues: minimal.length > 0 ? minimal : chosenClues };
    }
  }

  throw new Error(`Failed to synthesize unique ${isCircular ? 'circular' : 'linear'} puzzle for N=${n}`);
}

function buildLinearSeatingClues(target, names) {
  const n = target.length;
  const clues = [];

  for (let pos = 0; pos < n; pos++) {
    const person = target[pos];
    if (pos === 0 || pos === n - 1) {
      clues.push({
        text: `${names[person]} sits at the ${pos === 0 ? 'extreme left' : 'extreme right'} end of the row.`,
        test: (p) => seatIndex(p, person) === pos,
      });
    } else if (pos === Math.floor(n / 2) && n % 2 === 1) {
      clues.push({
        text: `${names[person]} sits exactly in the middle of the row.`,
        test: (p) => seatIndex(p, person) === pos,
      });
    } else {
      clues.push({
        text: `${names[person]} sits ${pos === 0 || pos === n - 1 ? '' : ''}at seat ${pos + 1} counting from the left end.`,
        test: (p) => seatIndex(p, person) === pos,
      });
    }

    if (pos > 0 && pos < n - 1) {
      clues.push({
        text: `${names[person]} does not sit at either extreme end of the row.`,
        test: (p) => {
          const idx = seatIndex(p, person);
          return idx !== 0 && idx !== n - 1;
        },
      });
    }

    for (let step = 1; step <= 3 && pos + step < n; step++) {
      const rightPerson = target[pos + step];
      if (step === 1) {
        clues.push({
          text: `${names[rightPerson]} sits immediately to the right of ${names[person]}.`,
          test: (p) => seatIndex(p, rightPerson) === seatIndex(p, person) + 1,
        });
        clues.push({
          text: `${names[person]} sits immediately to the left of ${names[rightPerson]}.`,
          test: (p) => seatIndex(p, person) === seatIndex(p, rightPerson) - 1,
        });
      } else {
        const ordinal = step === 2 ? 'second' : 'third';
        clues.push({
          text: `${names[rightPerson]} sits ${ordinal} to the right of ${names[person]}.`,
          test: (p) => seatIndex(p, rightPerson) === seatIndex(p, person) + step,
        });
        clues.push({
          text: `${names[person]} sits ${ordinal} to the left of ${names[rightPerson]}.`,
          test: (p) => seatIndex(p, person) === seatIndex(p, rightPerson) - step,
        });
      }
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const p1 = target[i];
      const p2 = target[j];
      if (Math.abs(i - j) > 1) {
        clues.push({
          text: `${names[p1]} and ${names[p2]} are not adjacent to each other.`,
          test: (p) => Math.abs(seatIndex(p, p1) - seatIndex(p, p2)) !== 1,
        });
      }
    }
  }

  return clues;
}

function buildCircularSeatingClues(target, names) {
  const n = target.length;
  const clues = [];
  // `target` is ordered clockwise. When all face the center:
  // right of pos = counterclockwise = (pos - step + n) % n
  // left of pos = clockwise = (pos + step) % n
  for (let pos = 0; pos < n; pos++) {
    const person = target[pos];
    for (let step = 1; step <= 3; step++) {
      const leftNeighbour = target[(pos + step) % n];
      const rightNeighbour = target[(pos - step + n) % n];
      if (step === 1) {
        clues.push({
          text: `${names[leftNeighbour]} sits immediately to the left of ${names[person]}.`,
          test: (p) => seatIndex(p, leftNeighbour) === (seatIndex(p, person) + 1) % n,
        });
        clues.push({
          text: `${names[rightNeighbour]} sits immediately to the right of ${names[person]}.`,
          test: (p) => seatIndex(p, rightNeighbour) === (seatIndex(p, person) - 1 + n) % n,
        });
      } else {
        const ordinal = step === 2 ? 'second' : 'third';
        clues.push({
          text: `${names[leftNeighbour]} sits ${ordinal} to the left of ${names[person]}.`,
          test: (p) => seatIndex(p, leftNeighbour) === (seatIndex(p, person) + step) % n,
        });
        clues.push({
          text: `${names[rightNeighbour]} sits ${ordinal} to the right of ${names[person]}.`,
          test: (p) => seatIndex(p, rightNeighbour) === (seatIndex(p, person) - step + n) % n,
        });
      }
    }

    if (n % 2 === 0 && pos < n / 2) {
      const oppPerson = target[(pos + n / 2) % n];
      clues.push({
        text: `${names[oppPerson]} sits directly opposite ${names[person]}.`,
        test: (p) => seatIndex(p, oppPerson) === (seatIndex(p, person) + n / 2) % n,
      });
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dist = Math.min((i - j + n) % n, (j - i + n) % n);
      if (dist > 1) {
        const p1 = target[i];
        const p2 = target[j];
        clues.push({
          text: `${names[p1]} is not an immediate neighbor of ${names[p2]}.`,
          test: (p) => {
            const a = seatIndex(p, p1);
            const b = seatIndex(p, p2);
            const d = Math.min((a - b + n) % n, (b - a + n) % n);
            return d !== 1;
          },
        });
      }
    }
  }

  return clues;
}

function buildOrderClues(target, names, ctx) {
  const n = target.length;
  const clues = [];
  // target[0] = highest/oldest, target[n-1] = lowest/youngest
  for (let i = 0; i < n; i++) {
    const p1 = target[i];
    if (i > 0 && i < n - 1) {
      clues.push({
        text: `${names[p1]} is neither the ${ctx.superMax} nor the ${ctx.superMin} among the group.`,
        test: (p) => {
          const idx = seatIndex(p, p1);
          return idx !== 0 && idx !== n - 1;
        },
      });
    }
    for (let j = i + 1; j < n; j++) {
      const p2 = target[j];
      const gap = j - i;
      if (gap === 1) {
        clues.push({
          text: `${names[p1]} ${ctx.noun} ${names[p2]}, with nobody ranking strictly between them.`,
          test: (p) => seatIndex(p, p2) === seatIndex(p, p1) + 1,
        });
      } else {
        clues.push({
          text: `Exactly ${gap - 1} ${gap - 1 === 1 ? 'person ranks' : 'people rank'} between ${names[p1]} and ${names[p2]}, and ${names[p1]} ${ctx.noun} ${names[p2]}.`,
          test: (p) => seatIndex(p, p2) === seatIndex(p, p1) + gap,
        });
      }
      clues.push({
        text: `${names[p1]} ${ctx.noun} ${names[p2]}.`,
        test: (p) => seatIndex(p, p1) < seatIndex(p, p2),
      });
    }
  }
  return clues;
}

function formatNameList(names) {
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function finalizeLogicalQuestion({
  text,
  conceptId,
  level,
  explanation,
  correctName,
  distractorNames,
  strategyTip,
  hintLevels,
  wrongReasonBuilder,
  parTimeSeconds,
  rng,
}) {
  const rawOptions = [correctName, ...distractorNames.slice(0, 3)];
  const tagged = shuffle(
    rawOptions.map((name, idx) => ({ name, isCorrect: idx === 0 })),
    rng
  );
  const options = tagged.map((t) => t.name);
  const correctOptionIndex = tagged.findIndex((t) => t.isCorrect);

  const wrongAnswerExplanations = {};
  OPTION_LETTERS.forEach((letter, idx) => {
    if (idx !== correctOptionIndex) {
      wrongAnswerExplanations[letter] = wrongReasonBuilder(options[idx]);
    }
  });

  return {
    text,
    type: 'mcq',
    skill: 'logical',
    conceptId,
    difficulty: randomEloForLevel(level, rng),
    explanation,
    options,
    correctOptionIndex,
    strategyTip,
    hintLevels,
    wrongAnswerExplanations,
    parTimeSeconds,
    active: true,
  };
}

function generateSeatingQuestion(level = 3, rng = Math.random) {
  const isCircular = level >= 3 && (level === 3 || level === 5 || rng() < 0.7);
  const sizeByLevel = { 1: 5, 2: 5, 3: 6, 4: 6, 5: 7 };
  const n = sizeByLevel[level] || 6;
  const names = shuffle(pickRandom(NAME_GROUPS, rng), rng).slice(0, n);

  const { targetOrder, clues } = synthesizeUniquePuzzle(
    n,
    isCircular,
    (target) => (isCircular ? buildCircularSeatingClues(target, names) : buildLinearSeatingClues(target, names)),
    rng
  );

  const orderedNames = targetOrder.map((idx) => names[idx]);
  let askText;
  let answerName;
  let distractorPool;

  if (isCircular) {
    const anchorPos = Math.floor(rng() * n);
    const anchorName = orderedNames[anchorPos];
    if (n % 2 === 0 && rng() < 0.4) {
      answerName = orderedNames[(anchorPos + n / 2) % n];
      askText = `Who sits directly opposite ${anchorName}?`;
    } else if (rng() < 0.5) {
      answerName = orderedNames[(anchorPos + 2) % n];
      askText = `Who sits second to the left of ${anchorName}?`;
    } else {
      answerName = orderedNames[(anchorPos - 1 + n) % n];
      askText = `Who sits immediately to the right of ${anchorName}?`;
    }
    distractorPool = orderedNames.filter((nm) => nm !== answerName && nm !== anchorName);
  } else {
    const queryIdx = Math.floor(rng() * n);
    answerName = orderedNames[queryIdx];
    if (queryIdx === 0) askText = 'Who sits at the extreme left end of the row?';
    else if (queryIdx === n - 1) askText = 'Who sits at the extreme right end of the row?';
    else if (queryIdx === Math.floor(n / 2) && n % 2 === 1) askText = 'Who sits exactly in the middle of the row?';
    else {
      const refName = orderedNames[queryIdx - 1];
      askText = `Who sits immediately to the right of ${refName}?`;
    }
    distractorPool = orderedNames.filter((nm) => nm !== answerName);
  }

  const intro = isCircular
    ? `${n} friends — ${formatNameList(names)} — are seated around a circular table facing the center.`
    : `${n} friends — ${formatNameList(names)} — ${pickRandom(ROW_CONTEXTS, rng)}.`;

  const text = `${intro} Clues: ${clues.map((c) => c.text).join(' ')} ${askText}`;
  const orderSummary = isCircular
    ? `Clockwise order starting with ${orderedNames[0]}: ${orderedNames.join(' -> ')} (and back to ${orderedNames[0]}).`
    : `Left-to-right seating order: ${orderedNames.join(' | ')}.`;

  return finalizeLogicalQuestion({
    text,
    conceptId: 'seating-arrangements',
    level,
    explanation: `Combining all clues yields one unique arrangement. ${orderSummary} Therefore, ${answerName} satisfies the question.`,
    correctName: answerName,
    distractorNames: shuffle(distractorPool, rng),
    strategyTip: isCircular
      ? 'Fix one person at the bottom seat facing inward, then chain relative left/right clues around the circle.'
      : 'Anchor anyone fixed at an end or seat number first, then lock immediate-neighbor pairs into the remaining slots.',
    hintLevels: {
      level1: isCircular
        ? 'Draw a circular diagram with equally spaced seats and anchor the first referenced person.'
        : 'Sketch a numbered left-to-right row of seats before placing individual names.',
      level2: `Start from the most concrete positional clue: "${clues[0].text}"`,
      level3: `Chain the remaining adjacency clues together to form the unique layout of all ${n} friends.`,
    },
    wrongReasonBuilder: (wrongName) =>
      `${wrongName} occupies a different seat in the uniquely determined arrangement built from the given clues.`,
    parTimeSeconds: Math.min(85, 35 + level * 8),
    rng,
  });
}

function generateOrderQuestion(level = 3, rng = Math.random) {
  const n = level <= 2 ? 5 : level <= 4 ? 6 : 7;
  const names = shuffle(pickRandom(NAME_GROUPS, rng), rng).slice(0, n);
  const ctx = pickRandom(ORDER_CONTEXTS, rng);

  const { targetOrder, clues } = synthesizeUniquePuzzle(
    n,
    false,
    (target) => buildOrderClues(target, names, ctx),
    rng
  );

  const orderedNames = targetOrder.map((idx) => names[idx]);
  const queryChoices = [
    { idx: 0, ask: `Who is the ${ctx.superMax} in the group?` },
    { idx: 1, ask: `Who occupies the second rank from the top?` },
    { idx: n - 1, ask: `Who is the ${ctx.superMin} in the group?` },
    { idx: n - 2, ask: `Who occupies the second rank from the bottom?` },
  ];
  const chosenQuery = pickRandom(queryChoices, rng);
  const answerName = orderedNames[chosenQuery.idx];
  const distractorPool = orderedNames.filter((nm) => nm !== answerName);

  const text = `${n} participants — ${formatNameList(names)} — ${ctx.intro}. Clues: ${clues.map((c) => c.text).join(' ')} ${chosenQuery.ask}`;
  const chainText = `Strict descending order: ${orderedNames.join(' > ')}.`;

  return finalizeLogicalQuestion({
    text,
    conceptId: 'blood-relations-order',
    level,
    explanation: `Resolving every pairwise comparison yields one strict ranking. ${chainText} Hence, the correct answer is ${answerName}.`,
    correctName: answerName,
    distractorNames: shuffle(distractorPool, rng),
    strategyTip: 'Chain inequalities into a single vertical rank ladder; anchor exact-gap clues before simple comparisons.',
    hintLevels: {
      level1: 'Write a strict ">" ranking chain linking pairwise comparisons into a single sequence.',
      level2: `Begin by applying the anchor constraint: "${clues[0].text}"`,
      level3: 'Place remaining participants using the gap and relative comparison clues until no rank swaps remain valid.',
    },
    wrongReasonBuilder: (wrongName) =>
      `${wrongName} sits at a different rank when all pairwise ordering constraints are satisfied.`,
    parTimeSeconds: Math.min(75, 30 + level * 7),
    rng,
  });
}

function generateLogicalBatch(conceptId, level = 3, count = 1, rng = Math.random) {
  const out = [];
  for (let i = 0; i < count; i++) {
    if (conceptId === 'seating-arrangements') {
      out.push(generateSeatingQuestion(level, rng));
    } else if (conceptId === 'blood-relations-order') {
      out.push(generateOrderQuestion(level, rng));
    } else {
      throw new Error(`Unsupported deterministic logical conceptId: ${conceptId}`);
    }
  }
  return out;
}

module.exports = {
  generateSeatingQuestion,
  generateOrderQuestion,
  generateLogicalBatch,
};
