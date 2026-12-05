import { memo, useMemo } from 'react';
import { DIRECTIONS, type DirectionDeg } from '../domain/compass/directions';
import type { Chart, Favorability, PalaceId } from '../domain/qimen/types';
import type { AnalysisResult } from '../domain/analysis/eventProfiles';

export interface QimenDialProps {
  chart: Chart | null;
  hasHeading: boolean;
  headingQuality?: 'valid' | 'uncertain' | 'unavailable' | 'manual';
  facing: DirectionDeg | null;
  selected: PalaceId | null;
  onSelect: (id: PalaceId) => void;
  assessment?: AnalysisResult | null;
  reducedMotion: boolean;
}

const C = 250;
/**
 * 同心環半徑（viewBox 500）。每一環只放一類資料，環帶之間的間距要大於字高，
 * 否則轉到斜角時相鄰兩環的字會黏在一起。
 */
/**
 * 同心環半徑（viewBox 500）。每一環只放一類資料。
 * 環帶由外向內：方位、八門、九星＋八神、天地干、太極。
 * 相鄰環帶間隔 ≥ 30 單位，轉到斜角時文字不會互相壓到。
 */
const R = {
  rim: 246, dirOut: 236, dirIn: 210,
  ring1In: 145, ring2In: 96, ring3In: 72, taiji: 62,
  dirText: 222, ring1: 178, ring2: 120, ring3: 84,
};

function pos(deg: number, r: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [C + r * Math.sin(rad), C - r * Math.cos(rad)];
}

function sector(r1: number, r2: number, from: number, to: number): string {
  const [x1, y1] = pos(from, r2);
  const [x2, y2] = pos(to, r2);
  const [x3, y3] = pos(to, r1);
  const [x4, y4] = pos(from, r1);
  return `M ${x1} ${y1} A ${r2} ${r2} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${r1} ${r1} 0 0 0 ${x4} ${y4} Z`;
}

const LINE = '#F0FAFF';
const TEXT = '#F2FBFF';
const DOOR_COLOR: Record<Favorability, string> = {
  favorable: '#8CFFE6', mixed: '#FFE6A8', caution: '#FFA3B0', neutral: '#F2FBFF', unknown: '#F2FBFF',
};

/** 星空（純裝飾；固定座標，不隨機）。 */
const STARFIELD = Array.from({ length: 90 }, (_, i) => {
  const a = (i * 137.508) % 360;
  const rr = 20 + ((i * 47) % 225);
  const [x, y] = pos(a, rr);
  return { x, y, r: i % 11 === 0 ? 1.7 : i % 4 === 0 ? 1.1 : 0.7, o: 0.25 + (i % 6) * 0.1 };
});

/**
 * 光塵（純裝飾）。固定種子、固定座標，不用 Math.random，所以每次 render 完全一致，
 * 也方便測試比對。數量刻意少（26 顆），符合規格「粒子初始上限 30」。
 */
const MOTES = Array.from({ length: 26 }, (_, i) => {
  const h = (n: number): number => {
    const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const a = h(1) * 360;
  const rr = 40 + h(2) * 190;
  const [x, y] = pos(a, rr);
  return { x, y, r: 1.6 + h(3) * 2.2, o: 0.18 + h(4) * 0.3, d: 6 + h(5) * 9, delay: -h(6) * 9 };
});

interface StackProps { deg: number; r: number; shift?: number; children: React.ReactNode }

/**
 * 以螢幕垂直方向堆疊多行文字；.upright 依 CSS 變數 --rot 反向旋轉，文字永遠正立。
 * shift：沿切線方向錯開（斜角格各環交錯排列，避免相鄰兩環的字左右相碰）。
 * 不畫暗底圓盤（那會在實景上留下明顯的深色圓塊），改用細描邊＋外圈光暈維持可讀。
 */
function Stack({ deg, r, shift = 0, children }: StackProps) {
  const rad = (deg * Math.PI) / 180;
  const [px, py] = pos(deg, r);
  const x = px + shift * Math.cos(rad);
  const y = py + shift * Math.sin(rad);
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <g className="upright halo-layer" textAnchor="middle" dominantBaseline="central" aria-hidden="true">{children}</g>
      <g className="upright" textAnchor="middle" dominantBaseline="central">{children}</g>
    </g>
  );
}

export const QimenDial = memo(function QimenDial({
  chart, hasHeading, headingQuality, facing, selected, onSelect, assessment, reducedMotion,
}: QimenDialProps) {
  const favors = useMemo(() => {
    const m = new Map<number, Favorability>();
    assessment?.directions.forEach((d) => m.set(d.palaceId, d.favorability));
    return m;
  }, [assessment]);
  const palaceById = useMemo(() => new Map(chart?.palaces.map((p) => [p.id, p]) ?? []), [chart]);

  return (
    <svg className={`dial ${reducedMotion ? 'still' : ''}`} viewBox="0 0 500 500" role="img" aria-label="奇門方位盤">
      <defs>
        {/* 盤底是玻璃，不是不透明盤：實景要透出來，霓虹才浮得起來 */}
        <radialGradient id="dial-bg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0e3a80" stopOpacity=".6" />
          <stop offset="58%" stopColor="#082354" stopOpacity=".6" />
          <stop offset="92%" stopColor="#05183d" stopOpacity=".5" />
          <stop offset="100%" stopColor="#04102a" stopOpacity=".18" />
        </radialGradient>
        {/* 盤外緣的柔光罩：靠近邊界淡出，不切出硬邊 */}
        <radialGradient id="dial-haze" gradientUnits="userSpaceOnUse" cx="250" cy="250" r="294">
          <stop offset="70%" stopColor="#031228" stopOpacity=".42" />
          <stop offset="100%" stopColor="#031228" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#d6f1ff" stopOpacity=".5" />
          <stop offset="100%" stopColor="#d6f1ff" stopOpacity="0" />
        </radialGradient>
        {/* 扇區由內往外漸亮，邊緣再疊一道光暈（照 BaziGFunAR 的三層法） */}
        <radialGradient id="good-fill" gradientUnits="userSpaceOnUse" cx="250" cy="250" r="238">
          <stop offset="28%" stopColor="#36EBC0" stopOpacity=".05" />
          <stop offset="76%" stopColor="#36EBC0" stopOpacity=".13" />
          <stop offset="100%" stopColor="#36EBC0" stopOpacity=".30" />
        </radialGradient>
        <radialGradient id="mix-fill" gradientUnits="userSpaceOnUse" cx="250" cy="250" r="238">
          <stop offset="28%" stopColor="#F2C879" stopOpacity=".04" />
          <stop offset="76%" stopColor="#F2C879" stopOpacity=".10" />
          <stop offset="100%" stopColor="#F2C879" stopOpacity=".24" />
        </radialGradient>
        <radialGradient id="bad-fill" gradientUnits="userSpaceOnUse" cx="250" cy="250" r="238">
          <stop offset="28%" stopColor="#DD6675" stopOpacity=".04" />
          <stop offset="76%" stopColor="#DD6675" stopOpacity=".11" />
          <stop offset="100%" stopColor="#DD6675" stopOpacity=".26" />
        </radialGradient>
        <filter id="glow" x="-8%" y="-8%" width="116%" height="116%">
          <feGaussianBlur stdDeviation="2.4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>

        {/* 掃描光束：頭亮尾淡的扇形，繞盤心旋轉（只是裝飾，不代表方位） */}
        <linearGradient id="sweep-fan" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9BE6FF" stopOpacity=".07" />
          <stop offset="50%" stopColor="#9BE6FF" stopOpacity=".03" />
          <stop offset="100%" stopColor="#9BE6FF" stopOpacity="0" />
        </linearGradient>
        {/* 掃描前緣：一道極細的亮線 */}
        <linearGradient id="sweep-edge" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#EAF9FF" stopOpacity="0" />
          <stop offset="40%" stopColor="#EAF9FF" stopOpacity=".3" />
          <stop offset="100%" stopColor="#EAF9FF" stopOpacity="0" />
        </linearGradient>
        {/* 光柱：從盤心往外的柔和光束，底部淡、中段最亮、尾端收掉 */}
        <linearGradient id="beam-fill" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#5FC8FF" stopOpacity="0" />
          <stop offset="35%" stopColor="#8FE0FF" stopOpacity=".16" />
          <stop offset="100%" stopColor="#8FE0FF" stopOpacity=".04" />
        </linearGradient>
        <linearGradient id="beam-core" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#F0FBFF" stopOpacity="0" />
          <stop offset="55%" stopColor="#F0FBFF" stopOpacity=".5" />
          <stop offset="100%" stopColor="#F0FBFF" stopOpacity=".12" />
        </linearGradient>
        <radialGradient id="mote" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#EAF9FF" stopOpacity=".9" />
          <stop offset="45%" stopColor="#7FDBFF" stopOpacity=".35" />
          <stop offset="100%" stopColor="#7FDBFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 盤面後方的深藍柔光：只暗化盤面所在區域，讓霓虹浮起來，盤外實景仍清楚 */}
      <circle cx={C} cy={C} r={R.rim + 46} fill="url(#dial-haze)" />{/* 裝飾層，先畫在最底 */}
      {/* 藍色玻璃底（半透，實景仍可見）與星點 */}
      <circle cx={C} cy={C} r={R.rim} fill="url(#dial-bg)" />
      {STARFIELD.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#EAF7FF" opacity={s.o * 0.75} />)}

      {/* 八道光柱：自盤心往外擴散，吉方亮、其餘淡。畫在文字之前，不遮字。
          長度收在盤緣以內，避免在盤外留下方形亮塊。 */}
      <g className="dial-beams" pointerEvents="none">
        {DIRECTIONS.map((d) => {
          const fav = favors.get(d.palaceId) ?? 'unknown';
          const strong = fav === 'favorable';
          const tone = strong ? '#7CF6D4' : fav === 'caution' ? '#FF9FB0' : fav === 'mixed' ? '#FFD9A0' : '#8FE0FF';
          const [x1, y1] = pos(d.deg, R.ring3In - 4);
          const [x2, y2] = pos(d.deg, R.dirIn - 6);
          return (
            <g key={`beam-${d.deg}`} opacity={strong ? 1 : 0.55}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tone} strokeWidth={strong ? 24 : 16} strokeOpacity=".09" strokeLinecap="round" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tone} strokeWidth={strong ? 8 : 5} strokeOpacity=".14" strokeLinecap="round" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#F4FCFF" strokeWidth={strong ? 1.5 : 1} strokeOpacity={strong ? 0.62 : 0.32} strokeLinecap="round" />
            </g>
          );
        })}
      </g>

      {/* 掃描光束：繞盤心旋轉的細扇形；純裝飾，方位語意一律以刻度為準 */}
      <g className="dial-sweep" pointerEvents="none" aria-hidden="true">
        <path d={`M ${C} ${C} L ${C} ${C - R.rim - 16} A ${R.rim + 16} ${R.rim + 16} 0 0 1 ${C + (R.rim + 16) * Math.sin((16 * Math.PI) / 180)} ${C - (R.rim + 16) * Math.cos((16 * Math.PI) / 180)} Z`} fill="url(#sweep-fan)" />
        <line x1={C} y1={C - R.ring3In} x2={C} y2={C - R.rim - 16} stroke="url(#sweep-edge)" strokeWidth="1" />
      </g>

      {/* 光塵：極輕的浮塵，數量固定、不隨機 */}
      <g className="dial-motes" pointerEvents="none" aria-hidden="true">
        {MOTES.map((m, i) => <circle key={i} cx={m.x} cy={m.y} r={m.r} fill="url(#mote)" opacity={m.o} />)}
      </g>

      {/* 同心環：寬而淡的底光 + 細白芯，兩層疊出「細線但會發光」；外框的底光再淡一階 */}
      <g fill="none" stroke="#7FC8FF" filter="url(#glow)" opacity=".2">
        <circle cx={C} cy={C} r={R.dirIn} strokeWidth="3" />
        <circle cx={C} cy={C} r={R.ring1In} strokeWidth="3" />
        <circle cx={C} cy={C} r={R.ring2In} strokeWidth="3" />
        <circle cx={C} cy={C} r={R.ring3In} strokeWidth="3" />
      </g>
      <circle cx={C} cy={C} r={R.rim} fill="none" stroke="#7FC8FF" strokeWidth="3" opacity=".16" />
      <g fill="none" stroke={LINE}>
        <circle cx={C} cy={C} r={R.rim} strokeWidth="1.15" opacity=".92" />
        <circle cx={C} cy={C} r={R.dirOut} strokeWidth="0.6" opacity=".4" />
        <circle cx={C} cy={C} r={R.dirIn} strokeWidth="0.9" opacity=".72" />
        <circle cx={C} cy={C} r={R.ring1In} strokeWidth="0.8" opacity=".62" />
        <circle cx={C} cy={C} r={R.ring2In} strokeWidth="0.8" opacity=".62" />
        <circle cx={C} cy={C} r={R.ring3In} strokeWidth="1" opacity=".78" />
      </g>

      <g className="dial-rot">
        {/* 扇區（可點）；選取與正對只用細亮邊標示，不再加粗 */}
        {DIRECTIONS.map((d) => {
          const fav = favors.get(d.palaceId) ?? 'unknown';
          const isSel = selected === d.palaceId;
          const isFacing = facing === d.deg;
          return (
            <path key={`sec-${d.deg}`} d={sector(R.ring3In, R.dirOut, d.deg - 22.5, d.deg + 22.5)}
              fill={fav === 'favorable' ? 'url(#good-fill)' : fav === 'mixed' ? 'url(#mix-fill)' : fav === 'caution' ? 'url(#bad-fill)' : isSel ? 'rgba(160,220,255,.1)' : 'transparent'}
              stroke={isSel ? '#8CFFE6' : isFacing ? '#FFFFFF' : 'none'}
              strokeWidth={isSel ? 1.4 : isFacing ? 1.2 : 0}
              className="dial-sector" role="button" tabIndex={0}
              aria-label={`${d.short} ${palaceById.get(d.palaceId)?.door ?? ''}`}
              onClick={() => onSelect(d.palaceId)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(d.palaceId); } }} />
          );
        })}

        {/* 八方分隔線：淡底光一路延伸到最外圈，白芯只有 0.7 -->
        {DIRECTIONS.map((d) => {
          const [x1, y1] = pos(d.deg + 22.5, R.ring3In);
          const [x2, y2] = pos(d.deg + 22.5, R.rim);
          return (
            <g key={`div-${d.deg}`} pointerEvents="none">
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#7FC8FF" strokeWidth="3" opacity=".16" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={LINE} strokeWidth="0.7" opacity=".72" />
            </g>
          );
        })}

        {/* 外刻度：每 5° 一格，15° 與 45° 加長；只留白芯，不再疊暈 */}
        {Array.from({ length: 72 }, (_, i) => {
          const deg = i * 5;
          const len = deg % 45 === 0 ? 7 : deg % 15 === 0 ? 4.5 : 2.5;
          const [x1, y1] = pos(deg, R.rim);
          const [x2, y2] = pos(deg, R.rim - len);
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={LINE} strokeWidth={deg % 45 === 0 ? 1 : 0.5} opacity={deg % 45 === 0 ? 0.9 : 0.5} pointerEvents="none" />;
        })}

        {/* 方位環（只放方位；宮名在詳情卡顯示，不在盤面重複佔一圈） */}
        {DIRECTIONS.map((d) => {
          const cardinal = d.deg % 90 === 0;
          const label = cardinal ? { 0: '北', 90: '東', 180: '南', 270: '西' }[d.deg as 0 | 90 | 180 | 270] : { 45: '東北', 135: '東南', 225: '西南', 315: '西北' }[d.deg as 45 | 135 | 225 | 315];
          return (
            <Stack key={`dir-${d.deg}`} deg={d.deg} r={R.dirText}>
              <text className={cardinal ? 't-dir-main' : 't-dir-sub'} fill={TEXT}>{label}</text>
            </Stack>
          );
        })}

        {/* 八門（主角）＋天地干（小字附在下方）：同一區塊上下排列，斜角與東西向都不會相撞 */}
        {DIRECTIONS.map((d) => {
          const p = palaceById.get(d.palaceId);
          const fav = favors.get(d.palaceId) ?? 'unknown';
          const heaven = p?.heavenStems.join('') || '—';
          const earth = p?.earthStems.join('') ?? '';
          return (
            <Stack key={`r1-${d.deg}`} deg={d.deg} r={R.ring1}>
              <text y={-9} className="t-door" fill={DOOR_COLOR[fav]}>{p?.door ?? '—'}</text>
              <text y={16} className="t-stems" fill={TEXT}>
                <tspan className="t-heaven">{heaven}</tspan>
                {earth && <tspan className="t-slash" fill="#8FB8D0" dx="1.2">/</tspan>}
                {earth && <tspan className="t-earth" fill="#86C9FF" dx="1.2">{earth}</tspan>}
              </text>
            </Stack>
          );
        })}

        {/* 九星（含天禽寄坤）與八神：星在上、神在下；窄螢幕隱藏八神，寬螢幕才顯示 */}
        {DIRECTIONS.map((d) => {
          const p = palaceById.get(d.palaceId);
          const stars = p?.stars ?? [];
          const label = stars.length > 1 ? stars.join('·') : stars[0] ?? '—';
          return (
            <Stack key={`r2-${d.deg}`} deg={d.deg} r={R.ring2}>
              <text y={-7} className="t-star" fill={TEXT}>{label}</text>
              {p?.deity && <text y={16} className="t-deity" fill="#A8D2EE">{p.deity}</text>}
            </Stack>
          );
        })}

      </g>

      {/* 太極中宮（置中、不隨羅盤轉動） */}
      <g role="button" tabIndex={0} aria-label="中宮太極" className="taiji" onClick={() => onSelect(5)} onKeyDown={(e) => { if (e.key === 'Enter') onSelect(5); }}>
        <circle cx={C} cy={C} r={R.ring3In - 2} fill="url(#core-glow)" />
        <circle cx={C} cy={C} r={R.taiji + 9} fill="none" stroke="#7FC8FF" strokeWidth="2.6" opacity=".18" />
        <circle cx={C} cy={C} r={R.taiji + 9} fill="none" stroke={LINE} strokeWidth="0.9" opacity=".85" />
        <g className={reducedMotion ? '' : 'taiji-spin'}>
          <circle cx={C} cy={C} r={R.taiji} fill="#041a3d" fillOpacity=".86" />
          <path d={`M ${C} ${C - R.taiji} A ${R.taiji} ${R.taiji} 0 0 1 ${C} ${C + R.taiji} A ${R.taiji / 2} ${R.taiji / 2} 0 0 1 ${C} ${C} A ${R.taiji / 2} ${R.taiji / 2} 0 0 0 ${C} ${C - R.taiji} Z`} fill="#F7FCFF" fillOpacity=".94" />
          <circle cx={C} cy={C - R.taiji / 2} r="10.5" fill="#041a3d" fillOpacity=".9" />
          <circle cx={C} cy={C + R.taiji / 2} r="10.5" fill="#F7FCFF" fillOpacity=".94" />
          <circle cx={C} cy={C - R.taiji / 2} r="10.5" fill="none" stroke="#9FD9F5" strokeWidth="1" opacity=".8" />
          <circle cx={C} cy={C + R.taiji / 2} r="10.5" fill="none" stroke="#0a3a70" strokeWidth="1" opacity=".8" />
        </g>
      </g>

      {/* 鏡頭朝向指標（固定在上方）；底部再加一道細白，避免與後方實景混在一起 */}
      <g pointerEvents="none">
        <path d={`M ${C} -6 L ${C - 8} 13 L ${C + 8} 13 Z`} fill="#36EBC0" />
        <path d={`M ${C} -6 L ${C - 8} 13 L ${C + 8} 13 Z`} fill="none" stroke="#041323" strokeWidth="1.2" opacity=".55" />
        {hasHeading && headingQuality !== 'valid' && <text x={C} y={-16} textAnchor="middle" className="t-warn" fill="#FFE29A">方位待校正</text>}
      </g>
    </svg>
  );
});

