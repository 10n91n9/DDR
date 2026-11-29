/**
 * DDR スコア表示 (3icecream 難易度表にスコアとランクを重ねて表示する)
 *
 * 使い方: 難易度表ページ (https://3icecream.com/difficulty_list/18 など) で
 *        ブックマークレットから window.DDRScore() を呼び出す。
 */
window.DDRScore = async (options = {}) => {
  // ------------------------------------------------------------
  // 設定
  // ------------------------------------------------------------
  const STATUS_ID = 'my-ddr-status'; // 進捗バナーの id
  const TOGGLE_ID = 'my-ddr-toggle'; // ランク表示トグルの id
  const STORAGE_KEY = 'ddrRankHidden'; // ランク表示トグルの保存キー
  const STATS_ID = 'my-ddr-stats'; // 統計パネルの id
  const STATS_TOGGLE_ID = 'my-ddr-stats-toggle'; // 統計トグルの id
  const STATS_STORAGE_KEY = 'ddrStatsHidden'; // 統計トグルの保存キー
  // 以下の寸法は「ジャケット幅が DESIGN_WIDTH (PC の表示) のとき」の値(px)。
  // 実際の表示では、ジャケット幅に比例して拡大・縮小する(スマホでも PC と同じ見た目の比率になる)。
  const DESIGN_WIDTH = 88;
  const BAND_HEIGHT = 28; // スコア黒帯の高さ
  const SCORE_FONT_SIZE = 19; // スコア文字サイズ
  const MIN_FONT_SIZE = 11; // 自動縮小の下限
  const RANK_FONT_SIZE = 21; // ランク文字サイズ

  // 統計パネル
  // 公開前の機能なので、既定では出さない。試すときだけ window.DDRScore({ stats: true }) で呼ぶ。
  // 公開するときは、この値を true にする。
  const STATS_DEFAULT = false;
  const enableStats = options.stats !== undefined ? Boolean(options.stats) : STATS_DEFAULT;
  // 「あと少し」の目標ランク候補 [表示名, 下限スコア]。選んだ目標はブラウザに保存する
  const TARGET_OPTIONS = [['995,000', 995000], ['AAA', 990000], ['AA+', 950000], ['AA', 900000], ['A+', 850000], ['A', 800000]];
  const TARGET_STORAGE_KEY = 'ddrStatsTarget';
  const UNCLEARED_LABEL = '未クリア'; // ランプが 0 (FAILED) の譜面
  const UNPLAYED_LABEL = '未プレー'; // スコアがない譜面
  // フレアランク: 0 = なし、1〜9 = I〜IX、10 = EX (サイトの CONST_FLARE_NAMES と同じ並び)
  const FLARE_NAMES = ['-', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'EX'];
  const FLARE_EX = 10;
  const FLARE_TARGETS = [['フレアEX', FLARE_EX], ['フレアIX', 9]]; // [表示名, 必要なフレアランクの値]
  const NEAR_COUNT = 5; // 「あと少し」の譜面を何件出すか

  // スマホでは、ジャケットがサイト側で拡大して表示される。バナーやパネルも同じ割合で拡大する(上限)
  const UI_SCALE_MAX = 2.2;
  const IMAGE_WAIT_MS = 120000; // 読み込み中のジャケットを待つ上限(ミリ秒)
  const SCORE_TIMEOUT_MS = 30000; // スコア取得のタイムアウト

  // スコアの数字の色 (ランクとは別の4段階)
  const scoreColor = (n) =>
    n >= 990000 ? '#FF2948' :
    n >= 950000 ? '#FFA273' :
    n >= 900000 ? '#FFFF70' :
    '#AFD18A';

  // ランク判定表: [下限スコア, 文字, 符号]
  const RANKS = [
    [990000, 'AAA', ''],
    [950000, 'AA', '+'],
    [900000, 'AA', ''],
    [890000, 'AA', '−'],
    [850000, 'A', '+'],
    [800000, 'A', ''],
    [790000, 'A', '−'],
    [750000, 'B', '+'],
    [700000, 'B', ''],
    [690000, 'B', '−'],
    [650000, 'C', '+'],
    [600000, 'C', ''],
    [590000, 'C', '−'],
    [550000, 'D', '+'],
    [0, 'D', ''],
  ];
  const rankOf = (n) => RANKS.find((r) => n >= r[0]);

  // ランク文字の色 (単色。html2canvas の「画像で保存」でも崩れない)
  const RANK_COLOR = {
    AAA: '#ffe680', // 明るい金
    AA: '#f5c518', // 濃い金
    A: '#fff04d', // 黄
    B: '#4db8ff', // 青
    C: '#ff6ec7', // ピンク
    D: '#b8b8b8', // 灰
  };

  // ランク文字の黒い縁取り (text-shadow なら html2canvas でも描画できる)
  const RANK_OUTLINE = [
    '1px 0 0 #000', '-1px 0 0 #000', '0 1px 0 #000', '0 -1px 0 #000',
    '1px 1px 0 #000', '-1px -1px 0 #000', '1px -1px 0 #000', '-1px 1px 0 #000',
  ].join(',');

  // ------------------------------------------------------------
  // 前回の表示を片付ける
  // ------------------------------------------------------------
  document.getElementById(STATUS_ID)?.remove();
  document.getElementById(TOGGLE_ID)?.remove();
  document.getElementById(STATS_ID)?.remove();
  document.getElementById(STATS_TOGGLE_ID)?.remove();

  let showRank = true;
  try {
    showRank = localStorage.getItem(STORAGE_KEY) !== '1';
  } catch (e) {
    /* localStorage が使えない環境では常に ON */
  }

  let showStats = true;
  try {
    showStats = localStorage.getItem(STATS_STORAGE_KEY) !== '1';
  } catch (e) {
    /* localStorage が使えない環境では常に ON */
  }

  // ------------------------------------------------------------
  // 画面の拡大率 (バナー・パネル・ボタンの大きさ)
  // ------------------------------------------------------------
  // スマホではページ全体が縮小して表示され、固定サイズ(px)のバナーなどが小さく見える。
  // サイト側で拡大されているジャケットの幅から割合を求め、同じだけ拡大する。PC では 1。
  const uiScale = (() => {
    const sample = document.querySelector('.div-jacket img.img-jacket');
    const width = sample ? sample.getBoundingClientRect().width : 0;
    if (!width) return 1;
    return Math.min(UI_SCALE_MAX, Math.max(1, Math.round((width / DESIGN_WIDTH) * 100) / 100));
  })();
  // zoom を掛けた要素の中では長さが拡大されるので、画面幅・高さに収まる上限を拡大率で割っておく
  const uiMaxWidth = Math.floor((window.innerWidth - 24) / uiScale);
  const uiMaxHeight = Math.floor((window.innerHeight * 0.7) / uiScale);

  // ------------------------------------------------------------
  // 進捗バナー
  // ------------------------------------------------------------
  const el = (tag, css, text) => {
    const e = document.createElement(tag);
    e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  };

  const box = el(
    'div',
    [
      'position:fixed', 'top:12px', 'right:12px', 'z-index:2147483647',
      'width:' + Math.min(300, uiMaxWidth) + 'px', 'zoom:' + uiScale, 'box-sizing:border-box',
      'padding:12px 28px 12px 14px', 'border-radius:8px',
      'background:#1f2029', 'color:#fff', 'font:13px/1.6 sans-serif',
      'box-shadow:0 4px 16px rgba(0,0,0,.5)', 'border-left:4px solid #4da3ff',
    ].join(';')
  );
  box.id = STATUS_ID;

  const head = el('div', 'font-weight:700;font-size:14px;margin-bottom:4px', 'DDRスコア表示');
  const line = el('div', 'white-space:pre-line');
  const track = el('div', 'height:4px;margin-top:8px;border-radius:2px;background:#444;overflow:hidden');
  const bar = el('div', 'height:4px;width:0;background:#4da3ff;transition:width .2s');
  track.appendChild(bar);

  const closeButton = el(
    'button',
    'position:absolute;top:4px;right:6px;border:0;background:none;color:#aaa;font-size:18px;cursor:pointer;line-height:1',
    '×'
  );
  closeButton.onclick = () => box.remove();

  box.append(head, line, track, closeButton);
  document.body.appendChild(box);

  // stopped: 警告やエラーで中断した後、進捗表示が上書きされないようにするフラグ
  let stopped = false;

  // p: 進捗 0〜1 (null なら進捗バーを隠す)
  const show = (text, color, p) => {
    line.textContent = text;
    box.style.borderLeftColor = color;
    if (p == null) track.style.display = 'none';
    else bar.style.width = Math.round(p * 240) + 'px';
  };

  // ------------------------------------------------------------
  // 統計パネル
  // ------------------------------------------------------------
  // 昇順にソート済みの配列から p (0〜1) 番目の値を求める(線形補間)
  const percentile = (sorted, p) => {
    const i = (sorted.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  };
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  // charts: [{ n: スコア, title: 曲名, level: 難易度(取得できなければ空), lamp: ランプ(取得できなければ null), flare: フレアランク(0〜10、取得できなければ null) }]
  // unplayed: [{ title: 曲名, level: 難易度 }]  (スコアがない譜面)
  // total: 難易度表の全譜面数
  const buildStatsPanel = (charts, total, unplayed) => {
    const scores = charts.map((c) => c.n).sort((a, b) => a - b);
    const played = scores.length;
    const flareOf = (c) => (c.flare === null || c.flare === undefined ? 0 : c.flare);
    const hasFlare = charts.some((c) => c.flare !== null && c.flare !== undefined);
    const mean = scores.reduce((a, b) => a + b, 0) / played;
    const median = percentile(scores, 0.5);
    const q1 = percentile(scores, 0.25);
    const q3 = percentile(scores, 0.75);

    // ランク分布 (AAA / AA系 / A系 / B系 / C系 / D系)
    const dist = {};
    scores.forEach((n) => {
      const key = rankOf(n)[1];
      dist[key] = (dist[key] || 0) + 1;
    });
    const families = ['AAA', 'AA', 'A', 'B', 'C', 'D'].filter((k) => dist[k]);

    const panel = el(
      'div',
      [
        'position:fixed', 'left:12px', 'bottom:12px', 'z-index:2147483645',
        'width:' + Math.min(440, uiMaxWidth) + 'px', 'max-height:' + uiMaxHeight + 'px', 'overflow:auto',
        'zoom:' + uiScale,
        'box-sizing:border-box', 'padding:12px 14px', 'border-radius:8px',
        'background:#1f2029', 'color:#e9e9ee', 'font:13px/1.5 sans-serif',
        'box-shadow:0 4px 16px rgba(0,0,0,.5)',
      ].join(';')
    );
    panel.id = STATS_ID;

    panel.appendChild(el('div', 'font-weight:700;font-size:14px;margin-bottom:10px', 'スコア統計'));

    // 数値カード
    const cards = el(
      'div',
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:12px'
    );
    const card = (label, value, sub) => {
      const c = el('div', 'background:#2a2c38;border-radius:8px;padding:8px 10px');
      c.appendChild(el('div', 'font-size:12px;color:#9a9aa8', label));
      c.appendChild(el('div', 'font-size:18px;font-weight:700;line-height:1.3', value));
      if (sub) c.appendChild(el('div', 'font-size:12px;color:#9a9aa8;overflow-wrap:anywhere', sub));
      cards.appendChild(c);
      return { label: c.children[0], value: c.children[1], sub: c.children[2] };
    };
    card('プレー済み', played + ' / ' + total, total ? Math.round((played / total) * 100) + '%' : '');
    card('平均スコア', fmt(mean), 'プレー済みのみ');
    card('中央値', fmt(median), '中央50%: ' + fmt(q1) + ' 〜 ' + fmt(q3));
    const achieveCard = card('', '', ' ');
    const flareCard = hasFlare ? card('', '', ' ') : null;
    card('最高スコア', fmt(scores[played - 1]), '最低 ' + fmt(scores[0]));
    panel.appendChild(cards);

    // ランク分布バー
    panel.appendChild(el('div', 'font-size:12px;color:#9a9aa8;margin-bottom:4px', 'ランク分布'));
    const bar = el('div', 'display:flex;height:22px;border-radius:4px;overflow:hidden;margin-bottom:6px');
    families.forEach((k) => {
      const pct = (dist[k] / played) * 100;
      bar.appendChild(
        el(
          'div',
          'display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#1a1a1a;' +
            'min-width:2px;width:' + pct + '%;background:' + RANK_COLOR[k],
          pct >= 14 ? k + ' ' + dist[k] : ''
        )
      );
    });
    panel.appendChild(bar);

    const legend = el('div', 'display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:#c9c9d3;margin-bottom:12px');
    families.forEach((k) => {
      const item = el('span', '');
      item.appendChild(el('span', 'display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;background:' + RANK_COLOR[k]));
      item.appendChild(document.createTextNode((k === 'AAA' ? 'AAA' : k + '系') + ' ' + dist[k]));
      legend.appendChild(item);
    });
    panel.appendChild(legend);

    // フレアランク分布 (データが取れたときだけ): EX / IX / VIII〜I / なし の4区分
    if (hasFlare) {
      const groups = [
        { name: 'EX', color: RANK_COLOR.AAA, text: '#1a1a1a', count: charts.filter((c) => flareOf(c) === 10).length },
        { name: 'IX', color: RANK_COLOR.AA, text: '#1a1a1a', count: charts.filter((c) => flareOf(c) === 9).length },
        { name: 'VIII〜I', color: RANK_COLOR.B, text: '#1a1a1a', count: charts.filter((c) => flareOf(c) >= 1 && flareOf(c) <= 8).length },
        { name: 'なし', color: '#4a4d5c', text: '#e9e9ee', count: charts.filter((c) => flareOf(c) === 0).length },
      ].filter((g) => g.count);
      panel.appendChild(el('div', 'font-size:12px;color:#9a9aa8;margin-bottom:4px', 'フレアランク分布'));
      const fbar = el('div', 'display:flex;height:22px;border-radius:4px;overflow:hidden;margin-bottom:6px');
      groups.forEach((g) => {
        const pct = (g.count / played) * 100;
        fbar.appendChild(
          el(
            'div',
            'display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;white-space:nowrap;' +
              'color:' + g.text + ';min-width:2px;width:' + pct + '%;background:' + g.color,
            pct >= 14 ? g.name + ' ' + g.count : ''
          )
        );
      });
      panel.appendChild(fbar);
      const flegend = el('div', 'display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:#c9c9d3;margin-bottom:12px');
      groups.forEach((g) => {
        const item = el('span', '');
        item.appendChild(el('span', 'display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;background:' + g.color));
        item.appendChild(document.createTextNode(g.name + ' ' + g.count));
        flegend.appendChild(item);
      });
      panel.appendChild(flegend);
    }

    // 目標の選択肢: スコアの目標 + フレア(取れたときだけ) + 未クリア(ランプが取れたときだけ) + 未プレー
    const options = TARGET_OPTIONS.map((t) => ({ label: t[0], threshold: t[1] }));
    if (hasFlare) FLARE_TARGETS.forEach((f) => options.push({ label: f[0], flare: f[1] }));
    if (charts.some((c) => c.lamp !== null && c.lamp !== undefined)) options.push({ label: UNCLEARED_LABEL });
    options.push({ label: UNPLAYED_LABEL });

    let targetIndex = options.findIndex((o) => o.label === 'AAA'); // 既定は AAA
    try {
      const saved = options.findIndex((o) => o.label === localStorage.getItem(TARGET_STORAGE_KEY));
      if (saved >= 0) targetIndex = saved;
    } catch (e) {
      /* 読めなければ既定の AAA */
    }

    panel.appendChild(el('div', 'font-size:12px;color:#9a9aa8;margin-bottom:6px', '目標'));
    const chips = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px');
    panel.appendChild(chips);
    const nearTitle = el('div', 'font-size:12px;color:#9a9aa8;margin-bottom:4px', '');
    panel.appendChild(nearTitle);
    const nearBox = el('div', '');
    panel.appendChild(nearBox);

    // 表を作る。head: [{text, right}]、rows: [[{text, right, color, title}, ...], ...]
    const buildTable = (head, rows) => {
      const table = el('table', 'width:100%;border-collapse:collapse;font-size:13px');
      const addRow = (cells, header) => {
        const tr = document.createElement('tr');
        cells.forEach((c) => {
          const td = el(
            header ? 'th' : 'td',
            'padding:4px 6px;border-bottom:1px solid #3a3c4a;font-weight:400' +
              ';color:' + (header ? '#9a9aa8' : c.color || '#e9e9ee') +
              ';text-align:' + (c.right ? 'right' : 'left') +
              (c.title
                ? ';width:100%;max-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
                : ';white-space:nowrap'),
            c.text
          );
          if (c.title) td.title = c.text;
          tr.appendChild(td);
        });
        table.appendChild(tr);
      };
      addRow(head, true);
      rows.forEach((r) => addRow(r, false));
      return table;
    };

    const levelNum = (c) => (c.level ? parseFloat(c.level) : Infinity);

    // 達成カード: スコアの目標を選んだときはスコアのカード、フレアの目標を選んだときはフレアのカードが変わる
    const setScoreCard = (label, threshold) => {
      const achieved = scores.filter((n) => n >= threshold).length;
      achieveCard.label.textContent = label + ' 達成';
      achieveCard.value.textContent = String(achieved);
      achieveCard.sub.textContent = 'プレー済みの ' + Math.round((achieved / played) * 100) + '%';
    };
    const setFlareCard = (label, need) => {
      if (!flareCard) return;
      const reached = charts.filter((c) => flareOf(c) >= need).length;
      flareCard.label.textContent = label + ' 達成';
      flareCard.value.textContent = String(reached);
      flareCard.sub.textContent = 'プレー済みの ' + Math.round((reached / played) * 100) + '%';
    };

    const renderTarget = () => {
      const opt = options[targetIndex];
      const label = opt.label;
      nearBox.textContent = '';

      // 選択チップ
      chips.textContent = '';
      options.forEach((o, i) => {
        const on = i === targetIndex;
        const chip = el(
          'button',
          'padding:3px 12px;border-radius:999px;font-size:12px;line-height:1.5;cursor:pointer;font-family:inherit;' +
            'border:1px solid ' + (on ? RANK_COLOR.AAA : '#3a3c4a') + ';' +
            'background:' + (on ? RANK_COLOR.AAA : 'transparent') + ';' +
            'color:' + (on ? '#1a1a1a' : '#e9e9ee') + ';font-weight:' + (on ? 700 : 400),
          o.label
        );
        chip.type = 'button';
        chip.onclick = () => {
          targetIndex = i;
          try {
            localStorage.setItem(TARGET_STORAGE_KEY, o.label);
          } catch (e) {
            /* 保存できなくても動作には影響しない */
          }
          renderTarget();
        };
        chips.appendChild(chip);
      });

      if (label === UNPLAYED_LABEL) {
        // 未プレー: 難易度の低い順
        const list = unplayed.slice().sort((a, b) => levelNum(a) - levelNum(b)).slice(0, NEAR_COUNT);
        const all = total || played + unplayed.length;
        achieveCard.label.textContent = label;
        achieveCard.value.textContent = String(unplayed.length);
        achieveCard.sub.textContent = '全譜面の ' + (all ? Math.round((unplayed.length / all) * 100) : 0) + '%';
        nearTitle.textContent = label + 'の譜面（難易度の低い順・上位' + NEAR_COUNT + '譜面）';
        if (!list.length) {
          nearBox.appendChild(el('div', 'color:#c9c9d3', '未プレーの譜面はありません'));
          return;
        }
        const hasLevel = list.some((c) => c.level);
        const head = [{ text: '曲名' }];
        if (hasLevel) head.push({ text: '難易度', right: true });
        nearBox.appendChild(
          buildTable(
            head,
            list.map((c) => {
              const cells = [{ text: c.title || '(曲名不明)', title: true }];
              if (hasLevel) cells.push({ text: c.level, right: true });
              return cells;
            })
          )
        );
        return;
      }

      if (label === UNCLEARED_LABEL) {
        // 未クリア: ランプが 0 (FAILED) の譜面。スコアの高い順
        const failed = charts.filter((c) => c.lamp === 0).sort((a, b) => b.n - a.n);
        const list = failed.slice(0, NEAR_COUNT);
        achieveCard.label.textContent = label;
        achieveCard.value.textContent = String(failed.length);
        achieveCard.sub.textContent = 'プレー済みの ' + Math.round((failed.length / played) * 100) + '%';
        nearTitle.textContent = label + 'の譜面（スコアの高い順・上位' + NEAR_COUNT + '譜面）';
        if (!list.length) {
          nearBox.appendChild(el('div', 'color:#c9c9d3', '未クリアの譜面はありません'));
          return;
        }
        const hasLevel = list.some((c) => c.level);
        const head = [{ text: '曲名' }];
        if (hasLevel) head.push({ text: '難易度', right: true });
        head.push({ text: 'スコア', right: true });
        nearBox.appendChild(
          buildTable(
            head,
            list.map((c) => {
              const cells = [{ text: c.title || '(曲名不明)', title: true }];
              if (hasLevel) cells.push({ text: c.level, right: true });
              cells.push({ text: fmt(c.n), right: true });
              return cells;
            })
          )
        );
        return;
      }

      if (opt.flare !== undefined) {
        // フレアの目標: そのランクに届いていない譜面を、スコアの高い順に
        const need = opt.flare;
        const rest = charts.filter((c) => flareOf(c) < need).sort((a, b) => b.n - a.n);
        const list = rest.slice(0, NEAR_COUNT);
        setFlareCard(label, need);
        nearTitle.textContent = label + ' まであと少し（スコアの高い順・上位' + NEAR_COUNT + '譜面）';
        if (!list.length) {
          nearBox.appendChild(el('div', 'color:#c9c9d3', 'プレー済みの譜面は全て ' + label + ' 以上です'));
          return;
        }
        const hasLevel = list.some((c) => c.level);
        const head = [{ text: '曲名' }];
        if (hasLevel) head.push({ text: '難易度', right: true });
        head.push({ text: 'スコア', right: true }, { text: 'フレア', right: true });
        nearBox.appendChild(
          buildTable(
            head,
            list.map((c) => {
              const cells = [{ text: c.title || '(曲名不明)', title: true }];
              if (hasLevel) cells.push({ text: c.level, right: true });
              cells.push({ text: fmt(c.n), right: true }, { text: FLARE_NAMES[flareOf(c)], right: true });
              return cells;
            })
          )
        );
        return;
      }

      // スコアの目標: 達成数と、あと少しの譜面
      const threshold = opt.threshold;
      setScoreCard(label, threshold);

      const near = charts
        .filter((c) => c.n < threshold)
        .sort((a, b) => b.n - a.n)
        .slice(0, NEAR_COUNT);
      nearTitle.textContent = label + ' まであと少し（上位' + NEAR_COUNT + '譜面）';
      if (!near.length) {
        nearBox.appendChild(el('div', 'color:#c9c9d3', '全てのプレー済み譜面が ' + label + ' 以上です'));
        return;
      }
      const hasLevel = near.some((c) => c.level);
      const head = [{ text: '曲名' }];
      if (hasLevel) head.push({ text: '難易度', right: true });
      head.push({ text: 'スコア', right: true }, { text: label + ' まで', right: true });
      nearBox.appendChild(
        buildTable(
          head,
          near.map((c) => {
            const cells = [{ text: c.title || '(曲名不明)', title: true }];
            if (hasLevel) cells.push({ text: c.level, right: true });
            cells.push(
              { text: fmt(c.n), right: true },
              { text: 'あと ' + fmt(threshold - c.n), right: true, color: '#FFA273' }
            );
            return cells;
          })
        )
      );
    };
    // 最初は、スコアのカードを AAA、フレアのカードをフレアEXにしておく(選んだ目標があれば、その分が上書きされる)
    setScoreCard('AAA', TARGET_OPTIONS.find((t) => t[0] === 'AAA')[1]);
    setFlareCard('フレアEX', FLARE_EX);
    renderTarget();
    return panel;
  };

  // ------------------------------------------------------------
  // メイン処理
  // ------------------------------------------------------------
  let frame;
  try {
    // --- 実行ページの確認 ---
    const pathMatch = location.pathname.match(/^\/difficulty_list\/(\d+)/);
    if (!pathMatch) {
      throw Error('難易度表のページ\n（3icecream.com/difficulty_list/18 など）\nで実行してください');
    }
    const level = pathMatch[1];

    // 前回追加した要素を消す
    document.querySelectorAll('.my-ddr-score').forEach((e) => e.remove());

    const images = [...document.querySelectorAll('.div-jacket img.img-jacket')];

    // --- 進捗表示 ---
    let scoreMsg = '読み込み中…';
    let scoreFrac = 0;
    let imgDone = 0;

    let drawn = null; // スコア描画後に入る要約文

    const render = () => {
      if (stopped) return;
      const imgFrac = images.length ? imgDone / images.length : 1;
      if (drawn) {
        show(
          drawn + '\n② ジャケット読み込み: ' + imgDone + '/' + images.length +
            '\n※「画像で保存」は読み込み完了後に押してください',
          '#4da3ff',
          imgFrac
        );
        return;
      }
      show(
        '① スコア取得: ' + scoreMsg + '\n② ジャケット読み込み: ' + imgDone + '/' + images.length,
        '#4da3ff',
        scoreFrac * 0.5 + imgFrac * 0.5
      );
    };
    render();

    // --- スコアの取得 ---
    // 難易度表のページは、ログイン中の自分のスコアを indexedAllScores に持っている(SP/DP の全譜面)。
    // これが使えれば、裏でスコアページを開く必要はない。
    // 使えない場合(サイト側の変更など)だけ、従来のとおり、裏でスコアページを開いて読み取る。
    // 戻り値: Map("曲ID-難易度番号" → スコア)。indexedAllScores が見つからなければ null。
    const pageLamps = new Map(); // "曲ID-難易度番号" → ランプ (0 = FAILED)
    const pageFlares = new Map(); // "曲ID-難易度番号" → フレアランク (0〜10)
    const readPageScores = () => {
      let index = null;
      try {
        index = typeof indexedAllScores !== 'undefined' ? indexedAllScores : window.indexedAllScores;
      } catch (e) {
        return null;
      }
      if (!index || typeof index !== 'object') return null;

      const map = new Map();
      Object.keys(index).forEach((key) => {
        const e = index[key];
        if (!e) return;
        const n = Number(e.score);
        if (!Number.isFinite(n) || n <= 0) return;
        const id = e.song_id != null && e.difficulty != null ? e.song_id + '-' + e.difficulty : key.replace('/', '-');
        map.set(id, n);
        if (e.lamp != null && Number.isFinite(Number(e.lamp))) pageLamps.set(id, Number(e.lamp));
        if (e.flare != null && Number.isFinite(Number(e.flare))) pageFlares.set(id, Math.max(0, Number(e.flare)));
      });
      return map;
    };
    const pageScores = readPageScores();

    // --- (予備) スコアページを裏で開く ---
    if (!pageScores) {
      frame = document.createElement('iframe');
      frame.style.cssText =
        'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      frame.src = '/ddr/home/' + level;
      document.body.appendChild(frame);
    }

    // スコア行(tr.tr-score)が出現するまで待つ
    const getRows = () =>
      new Promise((resolve, reject) => {
        let elapsed = 0;
        const timer = setInterval(() => {
          try {
            const doc = frame.contentDocument;
            if (!doc) throw Error('スコアページを読み込めません');

            const found = doc.querySelectorAll('tr.tr-score[id]');
            if (found.length) {
              clearInterval(timer);
              scoreMsg = '完了（' + found.length + '譜面）';
              scoreFrac = 1;
              render();
              resolve([...found]);
              return;
            }

            elapsed += 250;
            scoreMsg = '読み込み中… ' + Math.floor(elapsed / 1000) + '秒';
            render();
            if (elapsed >= SCORE_TIMEOUT_MS) {
              clearInterval(timer);
              reject(Error(
                'スコアを取得できませんでした。\n・3icecreamにログインしているか\n・スコアが登録されているか\nを確認してください'
              ));
            }
          } catch (e) {
            clearInterval(timer);
            reject(e);
          }
        }, 250);
      });

    // --- ジャケット画像 ---
    // ジャケットはサイト側が読み込む。こちらからは取得し直さず、読み込みが終わるのを待つだけ。
    const waitForImage = (img) =>
      new Promise((resolve) => {
        if (img.complete) {
          resolve();
          return;
        }
        const done = () => {
          clearTimeout(timer);
          img.removeEventListener('load', done);
          img.removeEventListener('error', done);
          resolve();
        };
        const timer = setTimeout(done, IMAGE_WAIT_MS);
        img.addEventListener('load', done);
        img.addEventListener('error', done);
      });

    const checkImage = async (img) => {
      try {
        if (stopped) return;
        await waitForImage(img);
      } finally {
        imgDone++;
        render();
      }
    };

    // 画像の待機はスコア取得と並行して走らせる
    const imagesPromise = Promise.all(images.map(checkImage));
    imagesPromise.catch(() => {});

    let scores; // Map("曲ID-難易度番号" → スコア)
    if (pageScores) {
      scores = pageScores;
      scoreMsg = '完了（ページ内のデータ）';
      scoreFrac = 1;
      render();
    } else {
      const rows = await getRows();

      // --- スコアを Map 化: キー "曲ID-難易度番号" ---
      scores = new Map();
      rows.forEach((row) => {
        const m = row.id.match(/^(.*)-d(\d+)$/);
        if (!m) return;
        const scoreEl = row.querySelector('.td-score .sp-score');
        if (!scoreEl) return;
        const n = Number(scoreEl.textContent.replace(/[^\d]/g, ''));
        if (Number.isFinite(n) && n > 0) scores.set(m[1] + '-' + m[2], n);
      });

      // --- SP/DP の不一致チェック (スコア取得直後に行う) ---
      const rowNums = new Set();
      const jacketNums = new Set();
      rows.forEach((r) => {
        const x = r.id.match(/-d(\d+)$/);
        if (x) rowNums.add(x[1]);
      });
      document.querySelectorAll('.div-jacket[id^="div-jacket-"]').forEach((j) => {
        const x = j.id.match(/-(\d+)$/);
        if (x) jacketNums.add(x[1]);
      });

      // 番号が全て5以上なら DP、全て4以下なら SP (推測。判定不能なら null)
      const modeOf = (set) => {
        const a = [...set].map(Number);
        if (!a.length) return null;
        if (a.every((v) => v >= 5)) return 'DP';
        if (a.every((v) => v <= 4)) return 'SP';
        return null;
      };

      const hasCommon = [...jacketNums].some((v) => rowNums.has(v));
      if (jacketNums.size && !hasCommon) {
        stopped = true;
        const tableMode = modeOf(jacketNums);
        const scoreMode = modeOf(rowNums);
        show(
          '表示モード（SP/DP）が一致していません。\n' +
            (tableMode && scoreMode ? '難易度表: ' + tableMode + ' / スコアページ: ' + scoreMode + '\n' : '') +
            'スコアページ（3icecream.com/ddr/home/' + level + '）を難易度表と同じモードに切り替えてから、もう一度実行してください。',
          '#ff9800'
        );
        return;
      }

      // スコアの取得は終わったので、裏のスコアページは閉じる
      // (このページもジャケットを読み込むため、残すとサーバーへの負荷が増える)
      frame.remove();
    }

    // ジャケットの枠の大きさは画像の読み込みに左右されないので、待たずに描画する

    // --- ジャケットごとにスコアとランクを描画 ---
    let count = 0;
    let scored = 0;
    const charts = [];
    const unplayed = [];

    // その譜面の難易度(15.55 など)。行の先頭セルから取れなければ空にする
    const levelOf = (jacket) => {
      const row = jacket.closest('tr');
      const first = row && row.firstElementChild;
      const text = first ? first.textContent.trim() : '';
      return /^\d+(\.\d+)?$/.test(text) ? text : '';
    };

    document.querySelectorAll('.div-jacket[id^="div-jacket-"]').forEach((jacket) => {
      const m = jacket.id.match(/^div-jacket-(.*)-(\d+)$/);
      if (!m) return;

      const n = scores.get(m[1] + '-' + m[2]);
      const img = jacket.querySelector('img.img-jacket');
      if (!img) return;

      const jacketRect = jacket.getBoundingClientRect();
      const imgRect = img.getBoundingClientRect();
      if (!imgRect.width || !imgRect.height) return;

      // ジャケット幅に合わせた拡大率 (PC の表示なら 1)
      const scale = imgRect.width / DESIGN_WIDTH;
      const bandH = Math.round(BAND_HEIGHT * scale);
      const scoreFs = Math.round(SCORE_FONT_SIZE * scale * 10) / 10;
      const minFs = Math.max(8, Math.round(MIN_FONT_SIZE * scale * 10) / 10);
      const rankFs = Math.round(RANK_FONT_SIZE * scale * 10) / 10;

      jacket.style.position = 'relative';
      const color = n ? scoreColor(n) : '#fff';

      // スコアの黒帯 (画像の下端に重ねる)
      const band = document.createElement('span');
      band.className = 'my-ddr-score';
      band.textContent = n ? n.toLocaleString('en-US') : '';
      band.style.cssText = [
        'position:absolute',
        'left:' + (imgRect.left - jacketRect.left) + 'px',
        'top:' + (imgRect.bottom - jacketRect.top - bandH) + 'px',
        'width:' + imgRect.width + 'px',
        'height:' + bandH + 'px',
        'display:flex', 'align-items:center', 'justify-content:center',
        'box-sizing:border-box', 'padding:0',
        'background:linear-gradient(rgba(0,0,0,.82),rgba(0,0,0,.92))',
        'color:' + color + '!important',
        'font-family:Poppins,"Segoe UI",Arial,sans-serif',
        'font-variant-numeric:tabular-nums',
        'font-size:' + scoreFs + 'px',
        '-webkit-text-size-adjust:none', 'text-size-adjust:none',
        'font-weight:900', 'letter-spacing:-.5px', 'line-height:1',
        'white-space:nowrap',
        'text-shadow:0 0 8px ' + color + '99,1px 1px 0 #000,-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000',
        'z-index:10', 'pointer-events:none',
      ].join(';');
      jacket.appendChild(band);

      if (n) {
        // 文字が帯からはみ出す場合は少しずつ縮める
        let fontSize = scoreFs;
        while (band.scrollWidth > band.clientWidth && fontSize > minFs) {
          fontSize -= 0.5;
          band.style.fontSize = fontSize + 'px';
        }

        // ランク文字 (ジャケット左上)
        const [, letter, sign] = rankOf(n);
        const rank = document.createElement('span');
        rank.className = 'my-ddr-score my-ddr-rank';
        rank.textContent = letter;
        rank.style.cssText = [
          'position:absolute',
          'left:' + (imgRect.left - jacketRect.left + 3 * scale) + 'px',
          'top:' + (imgRect.top - jacketRect.top + 1 * scale) + 'px',
          'display:inline-block', 'padding:0 2px 0 0',
          'font-family:Poppins,"Arial Black",Arial,sans-serif',
          'font-size:' + rankFs + 'px',
          '-webkit-text-size-adjust:none', 'text-size-adjust:none',
          'font-weight:900', 'font-style:italic', 'line-height:1.1',
          'letter-spacing:-1px', 'white-space:nowrap',
          'color:' + RANK_COLOR[letter] + '!important',
          'text-shadow:' + RANK_OUTLINE,
          'z-index:11', 'pointer-events:none',
        ].join(';');

        if (sign) {
          const signEl = document.createElement('span');
          signEl.textContent = sign;
          signEl.style.cssText =
            'font-size:.6em;position:relative;top:-.45em;margin-left:1px;letter-spacing:0';
          rank.appendChild(signEl);
        }
        jacket.appendChild(rank);
      }

      count++;
      const title = img.getAttribute('title') || '';
      if (n) {
        scored++;
        const chartId = m[1] + '-' + m[2];
        const lamp = pageLamps.has(chartId) ? pageLamps.get(chartId) : null;
        const flare = pageFlares.has(chartId) ? pageFlares.get(chartId) : null;
        charts.push({ n, title, level: levelOf(jacket), lamp, flare });
      } else {
        unplayed.push({ title, level: levelOf(jacket) });
      }
    });

    // --- ランク表示のトグルボタン ---
    const toggle = el(
      'button',
      [
        'position:fixed', 'bottom:16px', 'right:16px', 'z-index:2147483646', 'zoom:' + uiScale,
        'padding:9px 16px', 'border:1px solid #4da3ff', 'border-radius:20px',
        'background:#1f2029', 'color:#fff', 'font:700 13px/1 sans-serif',
        'cursor:pointer', 'box-shadow:0 2px 10px rgba(0,0,0,.5)',
      ].join(';')
    );
    toggle.id = TOGGLE_ID;

    const applyRankVisibility = () => {
      document.querySelectorAll('.my-ddr-rank').forEach((e) => {
        e.style.display = showRank ? 'inline-block' : 'none';
      });
      toggle.textContent = 'ランク表示: ' + (showRank ? 'ON' : 'OFF');
    };

    toggle.onclick = () => {
      showRank = !showRank;
      try {
        localStorage.setItem(STORAGE_KEY, showRank ? '0' : '1');
      } catch (e) {
        /* 保存できなくても動作には影響しない */
      }
      applyRankVisibility();
    };

    document.body.appendChild(toggle);
    applyRankVisibility();

    // --- 統計パネルと、その表示トグル ---
    if (enableStats && charts.length) {
      const statsPanel = buildStatsPanel(charts, count, unplayed);
      const statsToggle = el(
        'button',
        [
          'position:fixed', 'bottom:56px', 'right:16px', 'z-index:2147483646', 'zoom:' + uiScale,
          'padding:9px 16px', 'border:1px solid #4da3ff', 'border-radius:20px',
          'background:#1f2029', 'color:#fff', 'font:700 13px/1 sans-serif',
          'cursor:pointer', 'box-shadow:0 2px 10px rgba(0,0,0,.5)',
        ].join(';')
      );
      statsToggle.id = STATS_TOGGLE_ID;

      // 右下のボタンと重なる(スマホなど)ときは、パネルをボタンの上にずらす
      const placeStatsPanel = () => {
        if (!showStats) return;
        statsPanel.style.bottom = '12px';
        statsPanel.style.maxHeight = uiMaxHeight + 'px';
        const p = statsPanel.getBoundingClientRect();
        const t = statsToggle.getBoundingClientRect();
        if (!t.width || p.right <= t.left - 4) return; // 横に重ならない(PC など)
        const needed = window.innerHeight - t.top + 8; // 画面の下端から、ボタンの上端+余白まで
        statsPanel.style.bottom = Math.round(needed / uiScale) + 'px';
        statsPanel.style.maxHeight =
          Math.max(120, Math.min(uiMaxHeight, Math.floor((window.innerHeight - needed - 12) / uiScale))) + 'px';
      };

      const applyStatsVisibility = () => {
        statsPanel.style.display = showStats ? 'block' : 'none';
        statsToggle.textContent = '統計: ' + (showStats ? 'ON' : 'OFF');
        placeStatsPanel();
      };
      statsToggle.onclick = () => {
        showStats = !showStats;
        try {
          localStorage.setItem(STATS_STORAGE_KEY, showStats ? '0' : '1');
        } catch (e) {
          /* 保存できなくても動作には影響しない */
        }
        applyStatsVisibility();
      };

      document.body.appendChild(statsPanel);
      document.body.appendChild(statsToggle);
      applyStatsVisibility();
      window.addEventListener('resize', placeStatsPanel);
    }

    // --- 完了表示 ---
    if (scored === 0) {
      stopped = true;
      show('スコアが1件も表示できませんでした。\nログイン状態とスコア登録を確認してください。', '#ff9800');
      return;
    }

    // スコアの表示は完了。ジャケットの読み込みが終わるまで進捗を出す
    drawn = '① スコア表示: ' + scored + '/' + count + '譜面（未プレー ' + (count - scored) + '）';
    render();
    await imagesPromise;
    if (stopped) return;

    // 実際の画面の状態で数える(読み込みが失敗した画像と、読み込みが終わっていない画像)
    const notReady = [...document.querySelectorAll('.div-jacket img.img-jacket')].filter(
      (i) => !i.complete || i.naturalWidth === 0
    ).length;

    const summary = 'スコア表示: ' + scored + '/' + count + '譜面\n未プレー: ' + (count - scored) + '譜面';
    if (notReady) {
      show(
        '完了しました(ジャケット ' + notReady + ' 枚が表示できていません)\n' + summary +
          '\nページを再読み込みして、もう一度実行してください。',
        '#ff9800'
      );
    } else {
      show('完了しました\n' + summary + '\nジャケットも全て読み込み済みです。', '#4caf50');
      setTimeout(() => {
        if (box.isConnected) box.remove();
      }, 15000);
    }
  } catch (e) {
    stopped = true;
    show('エラーが発生しました\n' + e.message + '\n（詳細はコンソールを確認）', '#ff4d4f');
    console.error(e);
  } finally {
    if (frame) frame.remove();
  }
};
