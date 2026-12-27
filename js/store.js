/**
 * RemesApp Contable — Motor Contable y Persistencia (LocalStorage)
 */
(function () {
  window.RemesApp = window.RemesApp || {};

  const LEGACY_DEMO_KEY = 'remesapp_contable_state_v1';
  const STORAGE_KEY = 'remesapp_contable_clean_v1';

  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  const CURRENCY_RANK = {
    USD: 0,
    USDT: 1,
    EUR: 2,
    PEN: 3,
    CRC: 4,
    CLP: 5,
    VES: 6,
    COP: 7
  };

  function getUsdRateMap(mr = {}, settings = {}) {
    const vesSell = Number(settings.sellRate) || Number(mr.oficial) || 950;
    const vesCost = Number(settings.costRate) || Number(mr.binance) || Number(mr.paralelo) || 1100;
    const penBid = Number(mr.penBid) || 3.48;
    const penAsk = Number(mr.penAsk) || 3.50;
    const eurBid = Number(mr.eurBid) || 0.94;
    const eurAsk = Number(mr.eurAsk) || 0.94;
    const copBid = Number(mr.copBid) || 3370;
    const copAsk = Number(mr.copAsk) || 3390;
    const crcBid = Number(mr.crcBid) || 447;
    const crcAsk = Number(mr.crcAsk) || 452;
    const clpBid = Number(mr.clpBid) || 1030;
    const clpAsk = Number(mr.clpAsk) || 1034;

    return {
      USD: 1,
      USDT: 1,
      EUR: eurAsk || eurBid || 0.94,
      PEN: penAsk || penBid || 3.50,
      CRC: crcAsk || crcBid || 450,
      CLP: clpAsk || clpBid || 1030,
      VES: vesCost || vesSell || 1100,
      COP: copAsk || copBid || 3390,
      _vesSell: vesSell,
      _vesCost: vesCost,
      _penBid: penBid,
      _penAsk: penAsk,
      _eurBid: eurBid,
      _eurAsk: eurAsk,
      _copBid: copBid,
      _copAsk: copAsk,
      _crcBid: crcBid,
      _crcAsk: crcAsk,
      _clpBid: clpBid,
      _clpAsk: clpAsk
    };
  }

  function getPairSpec(inCurr = 'USD', outCurr = 'VES', mr = {}, settings = {}) {
    const r = getUsdRateMap(mr, settings);
    const rankIn = CURRENCY_RANK[inCurr] ?? 0;
    const rankOut = CURRENCY_RANK[outCurr] ?? 6;
    const isMul = rankIn <= rankOut;
    const unit = isMul ? `${outCurr}/${inCurr}` : `${inCurr}/${outCurr}`;

    const bidOf = (c) => {
      if (c === 'VES') return Number(settings.sellRate) || Number(mr.oficial) || r.VES;
      if (c === 'PEN') return r._penBid;
      if (c === 'EUR') return r._eurBid;
      if (c === 'COP') return r._copBid;
      if (c === 'CRC') return r._crcBid;
      if (c === 'CLP') return r._clpBid;
      return 1;
    };
    const askOf = (c) => {
      if (c === 'VES') return Number(settings.costRate) || Number(mr.binance) || Number(mr.paralelo) || r.VES;
      if (c === 'PEN') return r._penAsk;
      if (c === 'EUR') return r._eurAsk;
      if (c === 'COP') return r._copAsk;
      if (c === 'CRC') return r._crcAsk;
      if (c === 'CLP') return r._clpAsk;
      return 1;
    };

    const isDollar = (c) => c === 'USD' || c === 'USDT';
    let defaultSell = 1;
    let defaultCost = 1;

    if (inCurr === 'USD' && outCurr === 'USDT') {
      defaultSell = 0.98;
      defaultCost = 1.00;
    } else if (inCurr === 'USDT' && outCurr === 'USD') {
      defaultSell = 1.02;
      defaultCost = 1.00;
    } else if (outCurr === 'VES' && isDollar(inCurr)) {
      defaultSell = bidOf('VES');
      defaultCost = askOf('VES');
    } else if (inCurr === 'VES' && isDollar(outCurr)) {
      defaultSell = askOf('VES');
      defaultCost = bidOf('VES');
    } else if (outCurr === 'VES') {
      // X -> VES: VES por 1 X
      const bcvX = Number(mr[`${inCurr.toLowerCase()}VesBcv`]) || (bidOf('VES') / askOf(inCurr));
      const costX = Number(mr[`${inCurr.toLowerCase()}VesCost`]) || (askOf('VES') / askOf(inCurr));
      defaultSell = round2(bcvX);
      defaultCost = round2(costX);
    } else if (inCurr === 'VES') {
      // VES -> X: VES por 1 X
      const bcvX = bidOf('VES') / askOf(outCurr);
      const costX = askOf('VES') / askOf(outCurr);
      defaultSell = round2(costX * 1.05);
      defaultCost = round2(bcvX);
    } else if (isDollar(inCurr)) {
      // USD/USDT -> LOCAL (mul)
      defaultSell = bidOf(outCurr);
      defaultCost = askOf(outCurr);
    } else if (isDollar(outCurr)) {
      // LOCAL -> USD/USDT (div)
      defaultSell = askOf(inCurr);
      defaultCost = bidOf(inCurr);
    } else if (isMul) {
      // Más fuerte -> más débil: OUT por 1 IN
      const cross = r[outCurr] / r[inCurr];
      defaultSell = round2(cross * 0.96);
      defaultCost = round2(cross);
    } else {
      // Más débil -> más fuerte: IN por 1 OUT
      const cross = r[inCurr] / r[outCurr];
      defaultSell = round2(cross * 1.04);
      defaultCost = round2(cross);
    }

    return {
      inCurr,
      outCurr,
      mode: isMul ? 'mul' : 'div',
      unit,
      defaultSell,
      defaultCost
    };
  }

  function loadState() {
    const defaults = window.RemesApp.getDefaultState();
    try {
      // Eliminar cualquier dato de demostración guardado previamente en el navegador
      localStorage.removeItem(LEGACY_DEMO_KEY);

      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.transactions)) {
          const savedSettings = parsed.settings || {};
          parsed.settings = {
            ...defaults.settings,
            ...savedSettings
          };
          if (parsed.settings.businessName === 'VíaPay Control' || parsed.settings.businessName === 'REMESASTORRES') {
            parsed.settings.businessName = 'REMESAS TORRES';
          }
          if (!savedSettings.rate990PresetApplied) {
            parsed.settings.sellRate = 990.00;
            parsed.settings.autoRateMode = 'manual';
            parsed.settings.rate990PresetApplied = true;
            saveState(parsed);
          }
          parsed.marketRates = {
            ...defaults.marketRates,
            ...(parsed.marketRates || {})
          };
          return parsed;
        }
      }
    } catch (e) {
      console.warn('No se pudo cargar estado previo, usando estado inicial.', e);
    }
    saveState(defaults);
    return defaults;
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Error guardando en localStorage:', e);
    }
  }

  const Store = {
    state: loadState(),
    listeners: [],

    subscribe(fn) {
      this.listeners.push(fn);
    },

    notify() {
      saveState(this.state);
      this.listeners.forEach((fn) => fn(this.state));
    },

    clearAllData() {
      const fresh = window.RemesApp.getDefaultState();
      fresh.settings = {
        ...fresh.settings,
        businessName: this.state.settings.businessName,
        operatorName: this.state.settings.operatorName,
        sellRate: this.state.settings.sellRate,
        costRate: this.state.settings.costRate,
        autoRateMode: this.state.settings.autoRateMode,
        autoSpreadPct: this.state.settings.autoSpreadPct
      };
      fresh.marketRates = { ...(this.state.marketRates || fresh.marketRates) };
      this.state = fresh;
      this.notify();
    },

    resetToDemo() {
      this.clearAllData();
    },

    importBackup(jsonObj) {
      if (!jsonObj || !Array.isArray(jsonObj.accounts) || !Array.isArray(jsonObj.transactions)) {
        throw new Error('El archivo no tiene una estructura contable válida.');
      }
      const defaults = window.RemesApp.getDefaultState();
      this.state = {
        ...defaults,
        ...jsonObj,
        settings: { ...defaults.settings, ...(jsonObj.settings || {}) },
        marketRates: { ...defaults.marketRates, ...(jsonObj.marketRates || {}) },
        clients: Array.isArray(jsonObj.clients) ? jsonObj.clients : [],
        closures: Array.isArray(jsonObj.closures) ? jsonObj.closures : []
      };
      this.notify();
    },

    // ---- Consultas y Cálculos ----

    getAccount(id) {
      return this.state.accounts.find((a) => a.id === id) || null;
    },

    getClient(id) {
      return this.state.clients.find((c) => c.id === id) || null;
    },

    getTransaction(id) {
      return this.state.transactions.find((t) => t.id === id) || null;
    },

    getUsdRateMap() {
      return getUsdRateMap(this.state.marketRates || {}, this.state.settings || {});
    },

    getPairSpec(inCurr, outCurr) {
      return getPairSpec(inCurr, outCurr, this.state.marketRates || {}, this.state.settings || {});
    },

    /**
     * Calcula desglose de remesa antes de guardarla
     * direction: '<IN>_TO_<OUT>' entre USD, USDT, EUR, PEN, COP, CRC, CLP, VES
     */
    calculateRemittance({ direction = 'USD_TO_VES', amountIn = 0, feeUsd = 0, sellRate = 55.4, costRate = 58.2 }) {
      const amt = Math.max(0, Number(amountIn) || 0);
      const fee = Math.max(0, Number(feeUsd) || 0);
      const sRate = Math.max(0.0001, Number(sellRate) || 1);
      const cRate = Math.max(0.0001, Number(costRate) || 1);
      const rates = getUsdRateMap(this.state.marketRates || {}, this.state.settings || {});
      const vesCostRate = rates.VES;

      const [rawIn = 'USD', rawOut = 'VES'] = String(direction || 'USD_TO_VES').split('_TO_');
      const spec = getPairSpec(rawIn, rawOut, this.state.marketRates || {}, this.state.settings || {});
      const isDollarIn = rawIn === 'USD' || rawIn === 'USDT';
      const isDollarOut = rawOut === 'USD' || rawOut === 'USDT';
      const usdRateIn = rates[rawIn] || 1;
      const usdRateOut = rates[rawOut] || 1;

      if (rawIn === rawOut) {
        const netOut = Math.max(0, round2((amt * sRate) - fee));
        const profitUsd = round2(fee);
        return {
          totalClientPays: round2(amt + fee),
          amountOut: netOut,
          profitUsd,
          profitVes: round2(profitUsd * vesCostRate),
          marginPct: amt > 0 ? round2((profitUsd / amt) * 100) : 0
        };
      }

      if (spec.mode === 'mul') {
        const totalClientPays = isDollarIn ? round2(amt + fee) : round2(amt);
        const outDelivered = round2(amt * sRate);
        const costInInCurr = outDelivered / cRate;
        const profitInCurr = round2(totalClientPays - costInInCurr);
        const profitUsd = isDollarIn ? profitInCurr : round2((profitInCurr / usdRateIn) + fee);
        const profitVes = (isDollarIn && rawOut === 'VES') ? round2(profitUsd * cRate) : round2(profitUsd * vesCostRate);
        const marginPct = totalClientPays > 0 ? round2((profitInCurr / totalClientPays) * 100) : 0;

        const res = {
          totalClientPays,
          amountOut: outDelivered,
          profitUsd,
          profitVes,
          marginPct
        };
        if (rawIn === 'PEN') res.profitPen = profitInCurr;
        if (rawIn === 'EUR') res.profitEur = profitInCurr;
        return res;
      }

      // spec.mode === 'div' (tasa expresada en IN por 1 OUT)
      const rawOutDelivered = round2(amt / sRate);
      const netOut = Math.max(0, round2(rawOutDelivered - (fee * usdRateOut)));
      const costInInCurr = netOut * cRate;
      const profitInCurr = round2(amt - costInInCurr);
      const profitUsd = round2(profitInCurr / (isDollarOut ? cRate : usdRateIn));
      const profitVes = (rawIn === 'VES') ? profitInCurr : round2(profitUsd * vesCostRate);
      const marginPct = amt > 0 ? round2((profitInCurr / amt) * 100) : 0;

      const res = {
        totalClientPays: round2(amt),
        amountOut: netOut,
        profitUsd,
        profitVes,
        marginPct
      };
      if (rawIn === 'PEN') res.profitPen = profitInCurr;
      if (rawOut === 'PEN') res.profitPen = round2(profitUsd * rates.PEN);
      if (rawIn === 'EUR') res.profitEur = profitInCurr;
      if (rawOut === 'EUR') res.profitEur = round2(profitUsd * rates.EUR);
      return res;
    },

    computeStatus(collected, paidOut) {
      if (collected && paidOut) return 'cuadrado';
      if (!collected && paidOut) return 'por_cobrar';
      if (collected && !paidOut) return 'por_pagar';
      return 'pendiente_ambos';
    },

    /**
     * Métricas globales de liquidez, cuentas por cobrar/pagar y ganancias
     * period: 'today' | 'month' | 'all'
     */
    getMetrics(period = 'today') {
      const now = new Date();
      const todayPrefix = now.toISOString().slice(0, 10);
      const monthPrefix = now.toISOString().slice(0, 7);

      const liq = { USD: 0, USDT: 0, VES: 0, PEN: 0, EUR: 0, COP: 0, CRC: 0, CLP: 0 };
      const rec = { USD: 0, USDT: 0, VES: 0, PEN: 0, EUR: 0, COP: 0, CRC: 0, CLP: 0 };
      const pay = { USD: 0, USDT: 0, VES: 0, PEN: 0, EUR: 0, COP: 0, CRC: 0, CLP: 0 };

      this.state.accounts.forEach((acc) => {
        const c = liq.hasOwnProperty(acc.currency) ? acc.currency : 'USD';
        liq[c] += Number(acc.balance) || 0;
      });

      let pendingCount = 0;
      let periodProfitUsd = 0;
      let periodProfitVes = 0;
      let periodVolumeUsd = 0;
      let periodOpsCount = 0;
      let periodExpensesUsd = 0;

      const rates = getUsdRateMap(this.state.marketRates || {}, this.state.settings || {});

      this.state.transactions.forEach((tx) => {
        if (tx.status === 'anulado') return;

        if (tx.kind === 'remesa') {
          const cIn = rec.hasOwnProperty(tx.currencyIn) ? tx.currencyIn : 'USD';
          const cOut = pay.hasOwnProperty(tx.currencyOut) ? tx.currencyOut : 'VES';
          if (!tx.collected) {
            pendingCount++;
            const dueIn = (cIn === 'USD' || cIn === 'USDT')
              ? (Number(tx.amountIn) || 0) + (Number(tx.feeUsd) || 0)
              : (Number(tx.amountIn) || 0);
            rec[cIn] += dueIn;
          }
          if (!tx.paidOut) {
            if (tx.collected) pendingCount++;
            pay[cOut] += Number(tx.amountOut) || 0;
          }
        }

        const dateStr = tx.createdAt || '';
        const inPeriod =
          period === 'all' ||
          (period === 'today' && dateStr.startsWith(todayPrefix)) ||
          (period === 'month' && dateStr.startsWith(monthPrefix));

        if (!inPeriod) return;

        if (tx.kind === 'remesa') {
          periodOpsCount++;
          periodProfitUsd += Number(tx.profitUsd) || 0;
          periodProfitVes += Number(tx.profitVes) || 0;
          if (tx.currencyIn === 'VES' && (tx.currencyOut === 'USD' || tx.currencyOut === 'USDT')) {
            periodVolumeUsd += (Number(tx.amountOut) || 0);
          } else {
            const divRate = rates[tx.currencyIn] || 1;
            periodVolumeUsd += (Number(tx.amountIn) || 0) / divRate;
          }
        } else if (tx.kind === 'ajuste') {
          periodProfitUsd += Number(tx.profitUsd) || 0;
          periodProfitVes += Number(tx.profitVes) || 0;
          if ((Number(tx.profitUsd) || 0) < 0) {
            periodExpensesUsd += Math.abs(Number(tx.profitUsd) || 0);
          }
        }
      });

      const toUsd = (curr, val) => (rates[curr] > 0 ? val / rates[curr] : 0);
      const totalUsdOnly = liq.USD;
      const totalUsdtOnly = liq.USDT;
      const totalUsdLiquidity = liq.USD + liq.USDT;

      const eq = {
        ves: toUsd('VES', liq.VES),
        pen: toUsd('PEN', liq.PEN),
        eur: toUsd('EUR', liq.EUR),
        cop: toUsd('COP', liq.COP),
        crc: toUsd('CRC', liq.CRC),
        clp: toUsd('CLP', liq.CLP)
      };

      let estimatedPatrimonyUsd = totalUsdLiquidity + eq.ves + eq.pen + eq.eur + eq.cop + eq.crc + eq.clp;
      Object.keys(rec).forEach((c) => {
        estimatedPatrimonyUsd += toUsd(c, rec[c]) - toUsd(c, pay[c]);
      });

      return {
        totalUsdOnly: round2(totalUsdOnly),
        totalUsdtOnly: round2(totalUsdtOnly),
        totalUsdLiquidity: round2(totalUsdLiquidity),
        totalVesLiquidity: round2(liq.VES),
        totalPenLiquidity: round2(liq.PEN),
        totalEurLiquidity: round2(liq.EUR),
        totalCopLiquidity: round2(liq.COP),
        totalCrcLiquidity: round2(liq.CRC),
        totalClpLiquidity: round2(liq.CLP),
        vesInUsdEquivalent: round2(eq.ves),
        penInUsdEquivalent: round2(eq.pen),
        eurInUsdEquivalent: round2(eq.eur),
        copInUsdEquivalent: round2(eq.cop),
        crcInUsdEquivalent: round2(eq.crc),
        clpInUsdEquivalent: round2(eq.clp),
        receivablesByCurrency: Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, round2(v)])),
        payablesByCurrency: Object.fromEntries(Object.entries(pay).map(([k, v]) => [k, round2(v)])),
        receivableUsd: round2(rec.USD + rec.USDT),
        receivableVes: round2(rec.VES),
        receivablePen: round2(rec.PEN),
        receivableEur: round2(rec.EUR),
        receivableCop: round2(rec.COP),
        receivableCrc: round2(rec.CRC),
        receivableClp: round2(rec.CLP),
        payableVes: round2(pay.VES),
        payableUsd: round2(pay.USD + pay.USDT),
        payablePen: round2(pay.PEN),
        payableEur: round2(pay.EUR),
        payableCop: round2(pay.COP),
        payableCrc: round2(pay.CRC),
        payableClp: round2(pay.CLP),
        pendingCount,
        periodProfitUsd: round2(periodProfitUsd),
        periodProfitVes: round2(periodProfitVes),
        periodVolumeUsd: round2(periodVolumeUsd),
        periodOpsCount,
        periodExpensesUsd: round2(periodExpensesUsd),
        estimatedPatrimonyUsd: round2(estimatedPatrimonyUsd)
      };
    },

    // ---- Acciones Contables ----

    updateSettings(partial) {
      this.state.settings = {
        ...this.state.settings,
        ...partial
      };
      this.applyAutoRatesFromMarket();
      this.notify();
    },

    applyAutoRatesFromMarket() {
      const mr = this.state.marketRates || {};
      const st = this.state.settings;
      const bcv = Number(mr.oficial) || 0;
      const binanceOrPar = Number(mr.binance) || Number(mr.paralelo) || 0;

      if (st.autoRateMode === 'bcv_paralelo') {
        if (bcv > 0) st.sellRate = round2(bcv);
        if (binanceOrPar > 0) st.costRate = round2(binanceOrPar);
      } else if (st.autoRateMode === 'paralelo_spread') {
        const pct = Math.max(0, Math.min(90, Number(st.autoSpreadPct) || 0));
        if (binanceOrPar > 0) {
          st.costRate = round2(binanceOrPar);
          st.sellRate = round2(binanceOrPar * (1 - pct / 100));
        }
      } else if (st.autoRateMode === 'manual') {
        if ((Number(st.costRate) || 0) <= 0 && binanceOrPar > 0) {
          st.costRate = round2(binanceOrPar);
        }
      }
    },

    /**
     * Consulta en vivo BCV Oficial (DolarApi) y Binance P2P USDT/VES (CriptoYa)
     * y actualiza automáticamente las tasas del día.
     */
    async syncDolarApi() {
      this.state.marketRates = this.state.marketRates || {};
      this.state.marketRates.status = 'loading';
      this.notify();

      try {
        const [dolarRes, binanceRes, penRes, eurosRes, eurUsdtRes, copRes, crcRes, clpRes] = await Promise.allSettled([
          fetch('https://ve.dolarapi.com/v1/dolares', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/ves', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/pen', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://ve.dolarapi.com/v1/euros', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/eur', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/cop', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/crc', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          }),
          fetch('https://criptoya.com/api/usdt/clp', {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
          })
        ]);

        let gotAnyRate = false;

        if (dolarRes.status === 'fulfilled' && dolarRes.value.ok) {
          const list = await dolarRes.value.json();
          if (Array.isArray(list)) {
            const oficialObj = list.find(
              (item) => item.fuente === 'oficial' || /oficial|bcv/i.test(String(item.nombre || ''))
            );
            const paraleloObj = list.find(
              (item) => item.fuente === 'paralelo' || /paralelo|yadio/i.test(String(item.nombre || ''))
            );

            const oficialVal = Number(oficialObj?.promedio ?? oficialObj?.venta ?? oficialObj?.compra) || 0;
            const paraleloVal = Number(paraleloObj?.promedio ?? paraleloObj?.venta ?? paraleloObj?.compra) || 0;

            if (oficialVal > 0) {
              this.state.marketRates.oficial = round2(oficialVal);
              this.state.marketRates.oficialDate = oficialObj.fechaActualizacion || new Date().toISOString();
              gotAnyRate = true;
            }
            if (paraleloVal > 0) {
              this.state.marketRates.paralelo = round2(paraleloVal);
              this.state.marketRates.paraleloDate = paraleloObj.fechaActualizacion || new Date().toISOString();
              gotAnyRate = true;
            }
          }
        }

        if (binanceRes.status === 'fulfilled' && binanceRes.value.ok) {
          const cryptoData = await binanceRes.value.json();
          const bp2p = cryptoData?.binancep2p;
          const binanceBid = Number(bp2p?.bid ?? bp2p?.totalBid ?? bp2p?.ask) || 0;
          const binanceAsk = Number(bp2p?.ask ?? bp2p?.totalAsk ?? binanceBid) || 0;
          if (binanceBid > 0) {
            this.state.marketRates.binance = round2(binanceBid);
            this.state.marketRates.binanceAsk = round2(binanceAsk);
            this.state.marketRates.binanceDate = bp2p?.time
              ? new Date(bp2p.time * 1000).toISOString()
              : new Date().toISOString();
            gotAnyRate = true;
          }
        }

        if (penRes.status === 'fulfilled' && penRes.value.ok) {
          const penData = await penRes.value.json();
          const bp2pPen = penData?.binancep2p;
          const penBid = Number(bp2pPen?.bid ?? bp2pPen?.totalBid ?? bp2pPen?.ask) || 0;
          const penAsk = Number(bp2pPen?.ask ?? bp2pPen?.totalAsk ?? penBid) || 0;
          if (penBid > 0) {
            this.state.marketRates.penBid = round2(penBid);
            this.state.marketRates.penAsk = round2(penAsk);
            this.state.marketRates.penDate = bp2pPen?.time
              ? new Date(bp2pPen.time * 1000).toISOString()
              : new Date().toISOString();
            gotAnyRate = true;
          }
        }

        if (eurosRes.status === 'fulfilled' && eurosRes.value.ok) {
          const eurList = await eurosRes.value.json();
          if (Array.isArray(eurList)) {
            const eurOficialObj = eurList.find(
              (item) => item.fuente === 'oficial' || /oficial|bcv|euro/i.test(String(item.nombre || ''))
            );
            const eurParaleloObj = eurList.find(
              (item) => item.fuente === 'paralelo' || /paralelo/i.test(String(item.nombre || ''))
            );
            const eurOficialVal = Number(eurOficialObj?.promedio ?? eurOficialObj?.venta ?? eurOficialObj?.compra) || 0;
            const eurParaleloVal = Number(eurParaleloObj?.promedio ?? eurParaleloObj?.venta ?? eurParaleloObj?.compra) || 0;
            if (eurOficialVal > 0) {
              this.state.marketRates.eurBcv = round2(eurOficialVal);
              this.state.marketRates.eurDate = eurOficialObj.fechaActualizacion || new Date().toISOString();
              gotAnyRate = true;
            }
            if (eurParaleloVal > 0) {
              this.state.marketRates.eurParalelo = round2(eurParaleloVal);
              gotAnyRate = true;
            }
          }
        }

        if (eurUsdtRes.status === 'fulfilled' && eurUsdtRes.value.ok) {
          const eurData = await eurUsdtRes.value.json();
          const bp2pEur = eurData?.binancep2p;
          const eurBid = Number(bp2pEur?.bid ?? bp2pEur?.totalBid ?? bp2pEur?.ask) || 0;
          const eurAsk = Number(bp2pEur?.ask ?? bp2pEur?.totalAsk ?? eurBid) || 0;
          if (eurBid > 0) {
            this.state.marketRates.eurBid = round2(eurBid);
            this.state.marketRates.eurAsk = round2(eurAsk);
            gotAnyRate = true;
          }
        }

        const applyCryptoPair = (res, bidKey, askKey) => {
          if (res.status !== 'fulfilled' || !res.value.ok) return;
          return res.value.json().then((d) => {
            const bp = d?.binancep2p;
            const b = Number(bp?.bid ?? bp?.totalBid ?? bp?.ask) || 0;
            const a = Number(bp?.ask ?? bp?.totalAsk ?? b) || 0;
            if (b > 0) {
              this.state.marketRates[bidKey] = round2(b);
              this.state.marketRates[askKey] = round2(a);
              gotAnyRate = true;
            }
          }).catch(() => {});
        };
        await Promise.all([
          applyCryptoPair(copRes, 'copBid', 'copAsk'),
          applyCryptoPair(crcRes, 'crcBid', 'crcAsk'),
          applyCryptoPair(clpRes, 'clpBid', 'clpAsk')
        ]);

        const vesRef = this.state.marketRates.binance || this.state.marketRates.paralelo || 0;
        const bcvRef = this.state.marketRates.oficial || 0;
        const penRef = this.state.marketRates.penAsk || this.state.marketRates.penBid || 0;
        if (penRef > 0 && vesRef > 0) {
          this.state.marketRates.penVesCost = round2(vesRef / penRef);
        }
        if (penRef > 0 && bcvRef > 0) {
          this.state.marketRates.penVesBcv = round2(bcvRef / penRef);
        }
        const eurRef = this.state.marketRates.eurAsk || this.state.marketRates.eurBid || 0;
        if (eurRef > 0 && vesRef > 0) {
          this.state.marketRates.eurVesCost = round2(vesRef / eurRef);
        } else if (this.state.marketRates.eurParalelo > 0) {
          this.state.marketRates.eurVesCost = this.state.marketRates.eurParalelo;
        }

        if (!gotAnyRate) throw new Error('No se pudieron obtener tasas en vivo.');

        this.state.marketRates.lastSyncAt = new Date().toISOString();
        this.state.marketRates.status = 'live';

        this.applyAutoRatesFromMarket();
        this.notify();
        return this.state.marketRates;
      } catch (err) {
        console.warn('Error consultando tasas en vivo:', err);
        this.state.marketRates.status = (this.state.marketRates.oficial || this.state.marketRates.binance) ? 'cached' : 'error';
        this.notify();
        return null;
      }
    },

    addAccount({ name, type, currency, balance, holder }) {
      const id = 'acc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const newAcc = {
        id,
        name: name.trim(),
        type: (type || 'Cuenta').trim(),
        currency: currency || 'USD',
        balance: round2(Number(balance) || 0),
        holder: (holder || '').trim(),
        color: currency === 'VES'
          ? 'brand'
          : currency === 'USDT' || currency === 'EUR' || currency === 'CRC'
            ? 'warning'
            : currency === 'PEN' || currency === 'COP'
              ? 'success'
              : 'info'
      };
      this.state.accounts.push(newAcc);
      this.notify();
      return newAcc;
    },

    deleteAccount(accountId) {
      this.state.accounts = this.state.accounts.filter((a) => a.id !== accountId);
      this.notify();
    },

    getAccountHistory(accountId) {
      const txs = this.state.transactions.filter(
        (t) => t.accountInId === accountId || t.accountOutId === accountId
      );
      let totalIn = 0;
      let totalOut = 0;
      let totalPersonalOut = 0;
      let activeCount = 0;

      txs.forEach((tx) => {
        if (tx.status === 'anulado') return;
        activeCount++;
        if (tx.accountInId === accountId && (tx.kind !== 'remesa' || tx.collected)) {
          const isDollarIn = tx.currencyIn === 'USD' || tx.currencyIn === 'USDT';
          const inAmt = tx.kind === 'remesa' && isDollarIn
            ? round2((Number(tx.amountIn) || 0) + (Number(tx.feeUsd) || 0))
            : round2(Number(tx.amountIn) || 0);
          totalIn += inAmt;
        }
        if (tx.accountOutId === accountId && (tx.kind !== 'remesa' || tx.paidOut)) {
          const outAmt = round2(Number(tx.amountOut) || 0);
          totalOut += outAmt;
          if (tx.expenseCategory === 'gasto_personal') {
            totalPersonalOut += outAmt;
          }
        }
      });

      return {
        transactions: txs,
        totalIn: round2(totalIn),
        totalOut: round2(totalOut),
        totalPersonalOut: round2(totalPersonalOut),
        activeCount
      };
    },

    adjustAccountBalance({ accountId, newBalance, reason, isOperationalExpense, category }) {
      const acc = this.getAccount(accountId);
      if (!acc) throw new Error('Cuenta no encontrada');

      const target = round2(Number(newBalance) || 0);
      const diff = round2(target - acc.balance);
      if (diff === 0) return null;

      acc.balance = target;
      const rates = getUsdRateMap(this.state.marketRates || {}, this.state.settings || {});
      const costRate = rates.VES;

      const resolvedCategory = category || (diff < 0
        ? (isOperationalExpense ? 'gasto_operativo' : 'gasto_personal')
        : 'ingreso');

      let profitUsd = 0;
      let profitVes = 0;
      if (isOperationalExpense) {
        const usdDiv = rates[acc.currency] || 1;
        profitUsd = round2(diff / usdDiv);
        profitVes = acc.currency === 'VES' ? diff : round2(profitUsd * costRate);
      }

      let label = diff > 0 ? `Ingreso / Abono en ${acc.name}` : `Egreso / Ajuste en ${acc.name}`;
      if (resolvedCategory === 'gasto_personal') {
        label = `Gasto personal (${acc.name})`;
      } else if (resolvedCategory === 'gasto_operativo') {
        label = `Gasto operativo (${acc.name})`;
      } else if (resolvedCategory === 'ajuste') {
        label = `Ajuste de saldo (${acc.name})`;
      }

      const tx = {
        id: 'AJ-' + Math.floor(10000 + Math.random() * 90000),
        kind: 'ajuste',
        expenseCategory: resolvedCategory,
        createdAt: new Date().toISOString().slice(0, 19),
        clientId: null,
        clientName: label,
        recipientInfo: reason || 'Ajuste manual de saldo en caja/banco',
        amountIn: diff > 0 ? Math.abs(diff) : 0,
        currencyIn: acc.currency,
        feeUsd: 0,
        accountInId: diff > 0 ? acc.id : null,
        collected: true,
        refIn: resolvedCategory === 'gasto_personal' ? 'PERSONAL' : 'AJUSTE',
        sellRate: costRate,
        costRate: costRate,
        amountOut: diff < 0 ? Math.abs(diff) : 0,
        currencyOut: acc.currency,
        accountOutId: diff < 0 ? acc.id : null,
        paidOut: true,
        refOut: resolvedCategory === 'gasto_personal' ? 'PERSONAL' : 'AJUSTE',
        profitUsd,
        profitVes,
        status: 'cuadrado',
        notes: reason || 'Registro contable de cuenta.'
      };

      this.state.transactions.unshift(tx);
      this.notify();
      return tx;
    },

    /**
     * Registra cambio de divisa / fondeo entre dos cuentas propias (ej. Vender USDT -> Recibir VES)
     */
    recordExchange({ accountOutId, amountOut, accountInId, amountIn, reference, notes }) {
      const accOut = this.getAccount(accountOutId);
      const accIn = this.getAccount(accountInId);
      if (!accOut || !accIn) throw new Error('Selecciona cuentas de origen y destino válidas.');
      if (accOut.id === accIn.id) throw new Error('La cuenta origen y destino deben ser distintas.');

      const outVal = round2(Number(amountOut) || 0);
      const inVal = round2(Number(amountIn) || 0);
      if (outVal <= 0 || inVal <= 0) throw new Error('Los montos deben ser mayores a cero.');

      accOut.balance = round2(accOut.balance - outVal);
      accIn.balance = round2(accIn.balance + inVal);

      let impliedRate = 1;
      let rateUnit = '';
      if (accOut.currency !== accIn.currency) {
        const spec = getPairSpec(accOut.currency, accIn.currency, this.state.marketRates || {}, this.state.settings || {});
        impliedRate = spec.mode === 'mul' ? round2(inVal / outVal) : round2(outVal / inVal);
        rateUnit = spec.unit;
      }

      const tx = {
        id: 'FD-' + Math.floor(10000 + Math.random() * 90000),
        kind: 'fondeo',
        createdAt: new Date().toISOString().slice(0, 19),
        clientId: null,
        clientName: `Fondeo: ${accOut.name} → ${accIn.name}`,
        recipientInfo: impliedRate !== 1
          ? `Tasa implícita: ${impliedRate.toFixed(2)} ${rateUnit}`
          : 'Transferencia entre cuentas propias',
        amountIn: inVal,
        currencyIn: accIn.currency,
        feeUsd: 0,
        accountInId: accIn.id,
        collected: true,
        refIn: reference || 'TRASPASO',
        sellRate: impliedRate,
        costRate: impliedRate,
        amountOut: outVal,
        currencyOut: accOut.currency,
        accountOutId: accOut.id,
        paidOut: true,
        refOut: reference || 'TRASPASO',
        profitUsd: 0,
        profitVes: 0,
        status: 'cuadrado',
        notes: notes || 'Movimiento interno de liquidez.'
      };

      this.state.transactions.unshift(tx);
      this.notify();
      return tx;
    },

    /**
     * Registra una remesa completa y actualiza saldos según si ya fue cobrada y/o pagada
     */
    recordRemittance(payload) {
      const {
        direction = 'USD_TO_VES',
        clientId,
        clientName,
        recipientInfo,
        amountIn,
        feeUsd = 0,
        sellRate,
        costRate,
        accountInId,
        collected = true,
        refIn = '',
        accountOutId,
        paidOut = true,
        refOut = '',
        notes = ''
      } = payload;

      const accIn = this.getAccount(accountInId);
      const accOut = this.getAccount(accountOutId);
      if (!accIn || !accOut) throw new Error('Selecciona las cuentas de entrada y salida.');

      const [dirIn = 'USD', dirOut = 'VES'] = String(direction || 'USD_TO_VES').split('_TO_');
      if (accIn.currency !== dirIn) {
        throw new Error(`La cuenta de entrada debe ser en ${dirIn} (elegiste ${accIn.currency}).`);
      }
      if (accOut.currency !== dirOut) {
        throw new Error(`La cuenta de salida debe ser en ${dirOut} (elegiste ${accOut.currency}).`);
      }

      const calc = this.calculateRemittance({
        direction,
        amountIn,
        feeUsd,
        sellRate,
        costRate
      });

      const isUsdIn = dirIn === 'USD' || dirIn === 'USDT';
      const inCreditAmount = isUsdIn
        ? calc.totalClientPays
        : round2(Number(amountIn) || 0);

      if (collected) {
        accIn.balance = round2(accIn.balance + inCreditAmount);
      }
      if (paidOut) {
        accOut.balance = round2(accOut.balance - calc.amountOut);
      }

      const tx = {
        id: 'RM-' + Math.floor(10000 + Math.random() * 90000),
        kind: 'remesa',
        direction,
        createdAt: new Date().toISOString().slice(0, 19),
        clientId: clientId || null,
        clientName: (clientName || 'Cliente Directo').trim(),
        recipientInfo: (recipientInfo || 'Pago directo').trim(),
        amountIn: round2(Number(amountIn) || 0),
        currencyIn: accIn.currency,
        feeUsd: round2(Number(feeUsd) || 0),
        accountInId: accIn.id,
        collected: Boolean(collected),
        refIn: (refIn || (collected ? 'VERIFICADO' : 'POR COBRAR')).trim(),
        sellRate: round2(Number(sellRate) || 0),
        costRate: round2(Number(costRate) || 0),
        amountOut: calc.amountOut,
        currencyOut: accOut.currency,
        accountOutId: accOut.id,
        paidOut: Boolean(paidOut),
        refOut: (refOut || (paidOut ? 'EJECUTADO' : 'POR PAGAR')).trim(),
        profitUsd: calc.profitUsd,
        profitVes: calc.profitVes,
        status: this.computeStatus(Boolean(collected), Boolean(paidOut)),
        notes: (notes || '').trim()
      };

      this.state.transactions.unshift(tx);
      this.notify();
      return tx;
    },

    /**
     * Liquida un cobro pendiente (Por cobrar -> suma el dinero a la cuenta de entrada)
     */
    settleCollection(txId, accountInId, refIn) {
      const tx = this.getTransaction(txId);
      if (!tx || tx.collected || tx.status === 'anulado') return null;

      const accIn = this.getAccount(accountInId || tx.accountInId);
      if (!accIn) throw new Error('Cuenta de cobro no válida.');
      if (accIn.currency !== tx.currencyIn) {
        throw new Error(`La cuenta de cobro debe ser en ${tx.currencyIn}.`);
      }

      const creditAmount = (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT')
        ? round2(tx.amountIn + (tx.feeUsd || 0))
        : round2(tx.amountIn);

      accIn.balance = round2(accIn.balance + creditAmount);
      tx.accountInId = accIn.id;
      tx.currencyIn = accIn.currency;
      tx.collected = true;
      tx.refIn = (refIn || 'COBRADO').trim();
      tx.status = this.computeStatus(tx.collected, tx.paidOut);

      this.notify();
      return tx;
    },

    /**
     * Liquida un pago pendiente en destino (Por pagar -> resta el dinero de la cuenta de salida)
     */
    settlePayout(txId, accountOutId, refOut) {
      const tx = this.getTransaction(txId);
      if (!tx || tx.paidOut || tx.status === 'anulado') return null;

      const accOut = this.getAccount(accountOutId || tx.accountOutId);
      if (!accOut) throw new Error('Cuenta de pago no válida.');
      if (accOut.currency !== tx.currencyOut) {
        throw new Error(`La cuenta de pago debe ser en ${tx.currencyOut}.`);
      }

      accOut.balance = round2(accOut.balance - tx.amountOut);
      tx.accountOutId = accOut.id;
      tx.currencyOut = accOut.currency;
      tx.paidOut = true;
      tx.refOut = (refOut || 'PAGADO').trim();
      tx.status = this.computeStatus(tx.collected, tx.paidOut);

      this.notify();
      return tx;
    },

    /**
     * Anula un asiento contable y revierte su efecto en las cuentas afectadas
     */
    voidTransaction(txId) {
      const tx = this.getTransaction(txId);
      if (!tx || tx.status === 'anulado') return null;

      if (tx.collected && tx.accountInId) {
        const accIn = this.getAccount(tx.accountInId);
        if (accIn) {
          const isDollarIn = tx.currencyIn === 'USD' || tx.currencyIn === 'USDT';
          const creditAmount = tx.kind === 'remesa' && isDollarIn
            ? round2(tx.amountIn + (tx.feeUsd || 0))
            : round2(tx.amountIn);
          accIn.balance = round2(accIn.balance - creditAmount);
        }
      }

      if (tx.paidOut && tx.accountOutId) {
        const accOut = this.getAccount(tx.accountOutId);
        if (accOut) {
          accOut.balance = round2(accOut.balance + tx.amountOut);
        }
      }

      tx.status = 'anulado';
      this.notify();
      return tx;
    },

    addOrUpdateClient(data) {
      const parts = (data.name || 'Cliente').trim().split(/\s+/);
      const initials = ((parts[0]?.[0] || 'C') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();

      if (data.id) {
        const existing = this.getClient(data.id);
        if (existing) {
          Object.assign(existing, data, { initials });
          this.notify();
          return existing;
        }
      }

      const client = {
        id: 'cli-' + Date.now().toString(36),
        name: data.name.trim(),
        initials,
        phone: (data.phone || '').trim(),
        recipientName: (data.recipientName || data.name).trim(),
        bank: (data.bank || 'Banesco').trim(),
        paymentMethod: (data.paymentMethod || 'Pago Móvil').trim(),
        docId: (data.docId || '').trim(),
        accountDetail: (data.accountDetail || '').trim(),
        notes: (data.notes || '').trim()
      };
      this.state.clients.unshift(client);
      this.notify();
      return client;
    },

    deleteClient(clientId) {
      this.state.clients = this.state.clients.filter((c) => c.id !== clientId);
      this.notify();
    },

    saveDailyClosure(closureSummary) {
      const entry = {
        id: 'CL-' + Date.now().toString(36).toUpperCase(),
        closedAt: new Date().toISOString(),
        ...closureSummary
      };
      this.state.closures = this.state.closures || [];
      this.state.closures.unshift(entry);
      this.notify();
      return entry;
    },

    exportTransactionsCSV() {
      const headers = [
        'ID',
        'Fecha',
        'Tipo',
        'Cliente_Concepto',
        'Destinatario_Detalle',
        'Monto_Entrada',
        'Moneda_Entrada',
        'Comision_USD',
        'Cuenta_Entrada',
        'Cobrado',
        'Ref_Entrada',
        'Tasa_Cliente',
        'Tasa_Costo',
        'Monto_Salida',
        'Moneda_Salida',
        'Cuenta_Salida',
        'Pagado',
        'Ref_Salida',
        'Ganancia_USD',
        'Ganancia_VES',
        'Estado',
        'Notas'
      ];

      const escapeCsv = (val) => {
        const str = val === null || val === undefined ? '' : String(val);
        if (/[",\n]/.test(str)) {
          return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
      };

      const rows = this.state.transactions.map((t) => {
        const accIn = this.getAccount(t.accountInId);
        const accOut = this.getAccount(t.accountOutId);
        return [
          t.id,
          t.createdAt,
          t.kind,
          t.clientName,
          t.recipientInfo,
          t.amountIn,
          t.currencyIn,
          t.feeUsd || 0,
          accIn ? accIn.name : '',
          t.collected ? 'SI' : 'NO',
          t.refIn,
          t.sellRate,
          t.costRate,
          t.amountOut,
          t.currencyOut,
          accOut ? accOut.name : '',
          t.paidOut ? 'SI' : 'NO',
          t.refOut,
          t.profitUsd,
          t.profitVes,
          t.status,
          t.notes
        ].map(escapeCsv).join(',');
      });

      return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    }
  };

  window.RemesApp.Store = Store;
})();
