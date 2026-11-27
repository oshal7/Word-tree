// Ad cuts (storyboards) for Word Tree, run against the real game by scripts/marketing/record-ads.cjs.
// Principles (see marketing/STRATEGY.md): gameplay in the first frame, one idea per beat,
// captions ≤ 5 words, show the satisfying moments (sprout, combo, bridge, gold path), honest CTA.
(() => {
  const at = async (d, sec) => { const wait = sec * 1000 - (performance.now() - d._t0); if (wait > 0) await d.sleep(wait); };
  const begin = (d) => { d.reset(); d._t0 = performance.now(); };

  // Rivals sprout a busy first tree (gameplay from frame 1).
  async function sprout(d, start = 0.15, step = 0.32) {
    const { mira, juno, ravi, kai } = d.P;
    const plan = [[mira, 'farm'], [juno, 'hare'], [ravi, 'warm'], [mira, 'firm'], [juno, 'hire'], [ravi, 'ward'], [kai, 'form', 'farm']];
    for (let i = 0; i < plan.length; i++) {
      await at(d, start + i * step);
      const [p, w, parent] = plan[i];
      d.add(p, w, parent); d.cursor(p, w);
    }
  }

  window.__cuts = {
    // ---------------- 30 seconds ----------------
    async '30'(d) {
      begin(d);
      d.stage({ root: 'harm', target: 'free', mode: 'race', bots: 4 });
      d.boardOnly(true, false);
      d.caption('Change <em>one letter</em>…');
      await sprout(d);
      await at(d, 2.7);
      d.caption('…and grow a <em>tree</em>');
      d.boardOnly(false, false);
      d.select('harm');
      await at(d, 3.3); await d.swap(3, 'd');   // HARM → HARD
      await at(d, 4.5); await d.swap(1, 'e');   // HARD → HERD
      await at(d, 5.8);
      d.caption('Race <em>rivals</em> live');
      d.boardOnly(true, false);
      const { mira, juno, ravi, kai } = d.P;
      await at(d, 6.1); d.add(kai, 'card', 'hard'); d.cursor(kai, 'card');
      await at(d, 6.6); d.add(mira, 'fire'); d.cursor(mira, 'fire');
      await at(d, 7.1); d.add(juno, 'here'); d.cursor(juno, 'here');
      await at(d, 7.6); d.add(ravi, 'wire', 'hire'); d.cursor(ravi, 'wire');
      await at(d, 8.1); d.add(mira, 'fore', 'fire');
      await at(d, 9.0);
      d.caption('Chain <em>combos</em>');
      d.add('you', 'heed', 'herd');
      await at(d, 9.7); d.add('you', 'feed');
      await at(d, 10.4); d.add('you', 'fled');
      await at(d, 11.6);
      d.caption('Build <em>bridges</em>');
      await at(d, 12.9);
      d.caption('A <em>rival</em> is close!');
      d.add(juno, 'flee', 'fled'); d.cursor(juno, 'flee');
      await at(d, 14.6);
      d.caption('<em>Steal</em> the win!');
      d.select('flee');
      await at(d, 15.3); d.add('you', 'free', 'flee'); d.noDock(true, false);
      await at(d, 16.4); d.caption(null);
      await at(d, 19.2);
      // Forest Run
      d.noDock(false, true);
      d.stage({ root: 'cold', target: 'warm', mode: 'solo', bots: 0, difficulty: 'easy', kind: 'run', time: 75,
        run: { index: 2, bankMs: 75000, score: 1890, solved: 3, words: 18, bestCombo: 4, bridges: 5 } });
      d.boardOnly(true, true);
      d.caption('Endless <em>Forest Run</em>');
      await at(d, 19.8); d.add('you', 'cord');
      await at(d, 20.4); d.add('you', 'word');
      await at(d, 21.0); d.add('you', 'ward');
      await at(d, 21.7); d.add('you', 'warm'); d.noDock(true, false);
      await at(d, 23.4);
      // Simple words + more modes
      d.noDock(false, true);
      d.stage({ root: 'came', target: 'went', mode: 'coop', bots: 3, difficulty: 'easy' });
      d.boardOnly(true, true);
      d.caption('<em>Simple words</em> mode');
      await at(d, 23.8); d.add(d.P.mira, 'case');
      await at(d, 24.2); d.add('you', 'cane', 'came');
      await at(d, 24.6); d.add(d.P.juno, 'cast');
      await at(d, 25.0); d.add('you', 'wane', 'cane');
      await at(d, 25.4); d.add(d.P.ravi, 'want', 'wane');
      await at(d, 25.8); d.add('you', 'went', 'want');
      await at(d, 26.6);
      d.caption(null);
      d.endCard();
      await at(d, 30.0);
    },

    // ---------------- 15 seconds ----------------
    async '15'(d) {
      begin(d);
      d.stage({ root: 'harm', target: 'free', mode: 'race', bots: 4 });
      d.boardOnly(true, false);
      d.caption('Change <em>one letter</em>…');
      await sprout(d, 0.1, 0.28);
      await at(d, 2.3);
      d.caption('Two taps per word');
      d.boardOnly(false, false);
      d.select('harm');
      await at(d, 2.8); await d.swap(3, 'd');
      await at(d, 3.9); await d.swap(1, 'e');
      await at(d, 5.1);
      d.caption('Chain <em>combos</em>');
      d.boardOnly(true, false);
      d.add('you', 'heed', 'herd');
      await at(d, 5.7); d.add('you', 'feed');
      await at(d, 6.3); d.add('you', 'fled');
      await at(d, 7.3);
      d.caption('A <em>rival</em> is close…');
      d.add(d.P.juno, 'flee', 'fled'); d.cursor(d.P.juno, 'flee');
      await at(d, 8.4);
      d.caption('<em>Steal</em> the win!');
      d.add('you', 'free', 'flee'); d.noDock(true, false);
      await at(d, 10.3);
      d.caption(null);
      d.endCard();
      await at(d, 15.0);
    },

    // ---------------- 6 seconds (bumper) ----------------
    async '6'(d) {
      // Build the starting tree off-camera so the very first frame is a clean, busy tree.
      d.stage({ root: 'harm', target: 'free', mode: 'race', bots: 4 });
      d.boardOnly(true, true);
      const { mira, juno, ravi } = d.P;
      d.add(mira, 'farm'); d.add(juno, 'hare'); d.add(ravi, 'warm'); d.add(mira, 'firm'); d.add(juno, 'hire');
      d.cursor(mira, 'firm'); d.cursor(juno, 'hire');
      await d.sleep(1800);
      begin(d);
      d.caption('Change <em>one letter</em>');
      for (const [t, w] of [[0.3, 'hard'], [0.85, 'herd'], [1.4, 'heed'], [1.95, 'feed'], [2.5, 'fled'], [3.05, 'flee']]) {
        await at(d, t); d.add('you', w);
      }
      await at(d, 3.3); d.caption('Reach the <em>Crown!</em>');
      await at(d, 3.6); d.add('you', 'free'); d.noDock(true, false);
      await at(d, 4.5);
      d.caption(null);
      d.endCard({ sub: 'The word game that grows.' });
      await at(d, 6.0);
    },
  };
})();
