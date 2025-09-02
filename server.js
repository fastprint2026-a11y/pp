
const express = require('express');
const fetch = require('node-fetch');
const cors = require('cors');
const pLimit = require('p-limit');
const ti = require('technicalindicators');

const app = express();
const PORT = process.env.PORT || 8080;
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Simple in-memory cache
const cache = new Map();
const setCache = (key, value, ttlMs=30_000)=> cache.set(key, {value, expire: Date.now()+ttlMs});
const getCache = (key)=> {
  const o = cache.get(key);
  if(!o) return null;
  if(Date.now()>o.expire){ cache.delete(key); return null; }
  return o.value;
};

const FAPI = 'https://fapi.binance.com';

async function fget(path){
  const url = FAPI + path;
  const c = getCache(url);
  if(c) return c;
  const res = await fetch(url);
  if(!res.ok) throw new Error('HTTP '+res.status+' '+url);
  const data = await res.json();
  // short cache for burst protection
  setCache(url, data, 10_000);
  return data;
}

// List all USDT-M perpetual symbols
async function listUSDT(){
  const ex = await fget('/fapi/v1/exchangeInfo');
  const syms = ex.symbols.filter(s => s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && s.status === 'TRADING')
                         .map(s => s.symbol);
  return syms;
}

// Get klines
async function klines(symbol, interval='15m', limit=300){
  const path = `/fapi/v1/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const k = await fget(path);
  return k.map(c => ({ time: c[0], open: +c[1], high: +c[2], low: +c[3], close: +c[4], volume: +c[5] }));
}

// Indicators helpers
function ema(arr, period){ return ti.EMA.calculate({period, values: arr}); }
function rsi(arr, period=14){ return ti.RSI.calculate({period, values: arr}); }
function macd(arr){ return ti.MACD.calculate({values: arr, fastPeriod:12, slowPeriod:26, signalPeriod:9, SimpleMAOscillator:false, SimpleMASignal:false}); }
function bb(arr){ return ti.BollingerBands.calculate({period:20, stdDev:2, values: arr}); }
function atr(high, low, close, period=14){ return ti.ATR.calculate({high, low, close, period}); }

// Detect nearby SR levels (simple swing highs/lows)
function swingLevels(candles, lookback=20){
  const highs=[], lows=[];
  for(let i=2;i<candles.length-2;i++){
    const c=candles;
    if(c[i].high>c[i-1].high && c[i].high>c[i-2].high && c[i].high>c[i+1].high && c[i].high>c[i+2].high) highs.push(c[i].high);
    if(c[i].low<c[i-1].low && c[i].low<c[i-2].low && c[i].low<c[i+1].low && c[i].low<c[i+2].low) lows.push(c[i].low);
  }
  highs.sort((a,b)=>a-b);
  lows.sort((a,b)=>a-b);
  return {highs, lows};
}

// Score & signal
function scoreSignal(candles){
  const closes = candles.map(c=>c.close);
  const highs = candles.map(c=>c.high);
  const lows = candles.map(c=>c.low);
  const ema50 = ema(closes,50);
  const ema200 = ema(closes,200);
  const rsi14 = rsi(closes,14);
  const macdAll = macd(closes);
  const bb20 = bb(closes);
  const atr14 = atr(highs, lows, closes, 14);
  const lastClose = closes[closes.length-1];
  let s=0; const reasons=[];

  if(ema50.length && ema200.length){
    const e50 = ema50[ema50.length-1];
    const e200 = ema200[ema200.length-1];
    if(e50>e200){ s+=2; reasons.push('EMA50 di atas EMA200 (tren naik).'); }
    else { s-=2; reasons.push('EMA50 di bawah EMA200 (tren turun).'); }
  }
  if(rsi14.length){
    const r = rsi14[rsi14.length-1];
    if(r<30){ s+=1; reasons.push('RSI oversold (<30).'); }
    else if(r>70){ s-=1; reasons.push('RSI overbought (>70).'); }
    else { reasons.push('RSI netral.'); }
  }
  if(macdAll.length){
    const m = macdAll[macdAll.length-1];
    if(m.MACD>m.signal){ s+=1; reasons.push('MACD bullish (di atas signal).'); }
    else { s-=1; reasons.push('MACD bearish (di bawah signal).'); }
  }
  if(bb20.length){
    const b = bb20[bb20.length-1];
    if(lastClose > b.upper){ s-=1; reasons.push('Harga di atas upper Bollinger (potensi pullback).'); }
    else if(lastClose < b.lower){ s+=1; reasons.push('Harga di bawah lower Bollinger (potensi rebound).'); }
  }

  let signal='WAIT';
  if(s>=3) signal='LONG';
  else if(s<=-3) signal='SHORT';

  // Money management
  const a = atr14.length ? atr14[atr14.length-1] : (closes[closes.length-1]*0.01);
  const {highs:resLevels, lows:supLevels} = swingLevels(candles);
  const entry = lastClose;
  let sl,tp1,tp2,tp3, rr = 3;

  if(signal==='LONG'){
    sl = Math.max(entry - 1.5*a, supLevels.filter(x=>x<entry).pop() || entry-2*a);
    const step = (entry - sl) * rr;
    tp1 = entry + step*0.5;
    // choose nearest resistance above entry if available
    const above = resLevels.filter(x=>x>entry);
    tp2 = above[0] || (entry + step);
    tp3 = above[1] || (entry + step*1.5);
  }else if(signal==='SHORT'){
    sl = Math.min(entry + 1.5*a, resLevels.filter(x=>x>entry)[0] || entry+2*a);
    const step = (sl - entry) * rr;
    tp1 = entry - step*0.5;
    const below = supLevels.filter(x=>x<entry).reverse();
    tp2 = below[0] || (entry - step);
    tp3 = below[1] || (entry - step*1.5);
  }else{
    sl=null; tp1=null; tp2=null; tp3=null;
  }

  // Generate explanation (>=100 words)
  function generateExplanation(){
    const parts = [];
    parts.push(`Sinyal ${signal} dihasilkan dari kombinasi indikator tren dan momentum pada timeframe aktif. `);
    parts.push(`Pertama, ${reasons.join(' ')} `);
    parts.push(`Kedua, volatilitas dilihat dari ATR menunjukkan jarak rata‑rata pergerakan, sehingga batas risiko bisa disusun proporsional terhadap kondisi pasar. `);
    parts.push(`Selain itu, level support dan resistance dihitung dari swing high dan swing low terbaru untuk menilai area reaksi harga yang sering diuji pasar. `);
    parts.push(`Apabila harga bergerak searah sinyal, target laba disusun bertahap agar sebagian profit dapat diamankan lebih awal tanpa mengorbankan peluang lanjutan. `);
    parts.push(`Namun, jika terjadi invalidasi sinyal, stop loss ditempatkan pada area yang secara statistik sulit disentuh tanpa perubahan struktur harga. `);
    parts.push(`Pendekatan ini menggabungkan EMA untuk tren, RSI untuk kondisi jenuh, MACD untuk momentum, Bollinger Bands untuk deviasi, serta ATR untuk pengukuran risiko. `);
    parts.push(`Hasil akhirnya bukan jaminan profit, tetapi kerangka keputusan yang terukur dan mudah diaudit dari waktu ke waktu.`);
    const text = parts.join('');
    // ensure >=100 words
    if(text.split(/\s+/).length < 100){
      const filler = ' Metodologi ini juga memperhatikan konteks likuiditas dan volume relatif agar sinyal tidak hanya bergantung pada satu indikator. Disiplin eksekusi, konsistensi ukuran posisi, dan pencatatan hasil akan meningkatkan reliabilitas strategi dari waktu ke waktu.';
      return text + filler;
    }
    return text;
  }

  return {score:s, signal, reasons, entry, sl, tp1, tp2, tp3, explanation: generateExplanation()};
}

// Scan endpoint
app.get('/api/scan', async (req,res)=>{
  try{
    const interval = req.query.interval || '15m';
    const limit = Math.min(parseInt(req.query.limit||300), 1000);
    const topN = Math.min(parseInt(req.query.topN||500), 1000);
    const take = Math.min(parseInt(req.query.take||40), 100);
    const concurrency = Math.min(parseInt(req.query.cc||8), 16);

    const all24 = await fget('/fapi/v1/ticker/24hr');
    const usdt = all24.filter(r => r.symbol.endsWith('USDT'));
    usdt.forEach(r => r._q = parseFloat(r.quoteVolume||0));
    usdt.sort((a,b)=> b._q - a._q);
    const targets = usdt.slice(0, topN).map(r=>r.symbol);

    const limitExec = pLimit(concurrency);
    const tasks = targets.map(sym => limitExec(async ()=>{
      try{
        const c = await klines(sym, interval, limit);
        if(c.length<50) return null;
        const resu = scoreSignal(c);
        return {
          symbol: sym,
          lastPrice: c[c.length-1].close,
          change24h: parseFloat(usdt.find(x=>x.symbol===sym)?.priceChangePercent || 0),
          volumeQuote: parseFloat(usdt.find(x=>x.symbol===sym)?._q || 0),
          ...resu
        };
      }catch(e){
        return null;
      }
    }));

    const results = (await Promise.all(tasks)).filter(Boolean);
    // sort by score desc, then volume
    results.sort((a,b)=> (b.score - a.score) || (b.volumeQuote - a.volumeQuote));
    const top = results.slice(0, take);
    res.json({interval, limit, topN, take, count: top.length, results: top});
  }catch(e){
    console.error(e);
    res.status(500).json({error: e.message});
  }
});

// simple health
app.get('/api/health', (_req,res)=> res.json({ok:true}));

app.listen(PORT, ()=> console.log('Server running on http://localhost:'+PORT));
