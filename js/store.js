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

  function loadState() {
    const defaults = window.RemesApp.getDefaultState();
    try {
      // Eliminar cualquier dato de demostración guardado previamente en el navegador
      localStorage.removeItem(LEGACY_DEMO_KEY);

      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.transactions)) {
          parsed.settings = {
            ...defaults.settings,
            ...(parsed.settings || {})
          };
          if (parsed.settings.businessName === 'VíaPay Control' || parsed.settings.businessName === 'REMESASTORRES') {
            parsed.settings.businessName = 'REMESAS TORRES';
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
      this.state = jsonObj;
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

    /**
     * Calcula desglose de remesa antes de guardarla
     * direction: '<IN>_TO_<OUT>' entre USD, EUR, PEN, VES
     */
    calculateRemittance({ direction = 'USD_TO_VES', amountIn = 0, feeUsd = 0, sellRate = 55.4, costRate = 58.2 }) {
      const amt = Math.max(0, Number(amountIn) || 0);
      const fee = Math.max(0, Number(feeUsd) || 0);
      const sRate = Math.max(0.0001, Number(sellRate) || 1);
      const cRate = Math.max(0.0001, Number(costRate) || 1);
      const mr = this.state.marketRates || {};
      const vesCostRate = Number(this.state.settings.costRate) || Number(mr.binance) || Number(mr.paralelo) || 58.2;
      const penUsdRate = Number(mr.penAsk) || Number(mr.penBid) || 3.5;
      const eurUsdRate = Number(mr.eurAsk) || Number(mr.eurBid) || 0.94;

      const [rawIn = 'USD', rawOut = 'VES'] = String(direction || 'USD_TO_VES').split('_TO_');

      // 1. Cualquier divisa (USD, PEN, EUR) -> VES (tasa cotizada en VES por 1 unidad entrada)
      if (rawOut === 'VES' && rawIn !== 'VES') {
        const vesDelivered = round2(amt * sRate);
        const costInInCurr = vesDelivered / cRate;
        const profitInCurr = round2(amt - costInInCurr);
        const usdPerIn = rawIn === 'PEN' ? (1 / penUsdRate) : rawIn === 'EUR' ? (1 / eurUsdRate) : 1;
        const profitUsd = round2((profitInCurr * usdPerIn) + fee);
        const profitVes = rawIn === 'USD' ? round2(profitUsd * cRate) : round2(profitUsd * vesCostRate);
        const totalClientPays = rawIn === 'USD' ? round2(amt + fee) : round2(amt);
        const marginPct = rawIn === 'USD'
          ? (totalClientPays > 0 ? round2(((totalClientPays - (vesDelivered / cRate)) / totalClientPays) * 100) : 0)
          : (amt > 0 ? round2((profitInCurr / amt) * 100) : 0);

        const res = {
          totalClientPays,
          amountOut: vesDelivered,
          profitUsd: rawIn === 'USD' ? round2(totalClientPays - (vesDelivered / cRate)) : profitUsd,
          profitVes,
          marginPct
        };
        if (rawIn === 'PEN') res.profitPen = profitInCurr;
        if (rawIn === 'EUR') res.profitEur = profitInCurr;
        return res;
      }

      // 2. VES -> Cualquier divisa (USD, PEN, EUR) (tasa cotizada en VES por 1 unidad salida)
      if (rawIn === 'VES' && rawOut !== 'VES') {
        const outPerUsd = rawOut === 'PEN' ? penUsdRate : rawOut === 'EUR' ? eurUsdRate : 1;
        const rawOutDelivered = round2(amt / sRate);
        const netOut = Math.max(0, round2(rawOutDelivered - (fee * outPerUsd)));
        const costInVes = netOut * cRate;
        const profitVes = round2(amt - costInVes);
        const profitUsd = round2(profitVes / (rawOut === 'USD' ? cRate : vesCostRate));
        const marginPct = amt > 0 ? round2((profitVes / amt) * 100) : 0;
        const res = {
          totalClientPays: round2(amt),
          amountOut: netOut,
          profitUsd,
          profitVes,
          marginPct
        };
        if (rawOut === 'PEN') res.profitPen = round2(profitUsd * penUsdRate);
        if (rawOut === 'EUR') res.profitEur = round2(profitUsd * eurUsdRate);
        return res;
      }

      // 3. USD -> PEN o EUR (tasa cotizada en PEN/USD o EUR/USD)
      if (rawIn === 'USD' && (rawOut === 'PEN' || rawOut === 'EUR')) {
        const totalClientPays = round2(amt + fee);
        const outDelivered = round2(amt * sRate);
        const costInUsd = outDelivered / cRate;
        const profitUsd = round2(totalClientPays - costInUsd);
        const profitVes = round2(profitUsd * vesCostRate);
        const marginPct = totalClientPays > 0 ? round2((profitUsd / totalClientPays) * 100) : 0;
        return {
          totalClientPays,
          amountOut: outDelivered,
          profitUsd,
          profitVes,
          marginPct
        };
      }

      // 4. PEN o EUR -> USD (tasa cotizada en PEN/USD o EUR/USD)
      if ((rawIn === 'PEN' || rawIn === 'EUR') && rawOut === 'USD') {
        const usdDelivered = round2(amt / sRate);
        const netUsdOut = Math.max(0, round2(usdDelivered - fee));
        const costInInCurr = netUsdOut * cRate;
        const profitInCurr = round2(amt - costInInCurr);
        const profitUsd = round2(profitInCurr / cRate);
        const profitVes = round2(profitUsd * vesCostRate);
        const marginPct = amt > 0 ? round2((profitInCurr / amt) * 100) : 0;
        const res = {
          totalClientPays: round2(amt),
          amountOut: netUsdOut,
          profitUsd,
          profitVes,
          marginPct
        };
        if (rawIn === 'PEN') res.profitPen = profitInCurr;
        if (rawIn === 'EUR') res.profitEur = profitInCurr;
        return res;
      }

      // 5. EUR -> PEN (tasa cotizada en PEN/EUR)
      if (rawIn === 'EUR' && rawOut === 'PEN') {
        const penDelivered = round2(amt * sRate);
        const costInEur = penDelivered / cRate;
        const profitEur = round2(amt - costInEur);
        const profitUsd = round2((profitEur / eurUsdRate) + fee);
        const profitVes = round2(profitUsd * vesCostRate);
        const marginPct = amt > 0 ? round2((profitEur / amt) * 100) : 0;
        return {
          totalClientPays: round2(amt),
          amountOut: penDelivered,
          profitUsd,
          profitVes,
          profitEur,
          marginPct
        };
      }

      // 6. PEN -> EUR (tasa cotizada en PEN/EUR)
      if (rawIn === 'PEN' && rawOut === 'EUR') {
        const eurDelivered = round2(amt / sRate);
        const netEurOut = Math.max(0, round2(eurDelivered - (fee * eurUsdRate)));
        const costInPen = netEurOut * cRate;
        const profitPen = round2(amt - costInPen);
        const profitUsd = round2(profitPen / penUsdRate);
        const profitVes = round2(profitUsd * vesCostRate);
        const marginPct = amt > 0 ? round2((profitPen / amt) * 100) : 0;
        return {
          totalClientPays: round2(amt),
          amountOut: netEurOut,
          profitUsd,
          profitVes,
          profitPen,
          marginPct
        };
      }

      // Respaldo (misma moneda 1:1)
      const netOut = Math.max(0, round2((amt * sRate) - fee));
      const profitUsd = round2(fee);
      return {
        totalClientPays: round2(amt + fee),
        amountOut: netOut,
        profitUsd,
        profitVes: round2(profitUsd * vesCostRate),
        marginPct: amt > 0 ? round2((profitUsd / amt) * 100) : 0
      };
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

      let totalUsdLiquidity = 0;
      let totalVesLiquidity = 0;
      let totalPenLiquidity = 0;
      let totalEurLiquidity = 0;

      this.state.accounts.forEach((acc) => {
        if (acc.currency === 'VES') {
          totalVesLiquidity += Number(acc.balance) || 0;
        } else if (acc.currency === 'PEN') {
          totalPenLiquidity += Number(acc.balance) || 0;
        } else if (acc.currency === 'EUR') {
          totalEurLiquidity += Number(acc.balance) || 0;
        } else {
          totalUsdLiquidity += Number(acc.balance) || 0;
        }
      });

      let receivableUsd = 0;
      let receivableVes = 0;
      let receivablePen = 0;
      let receivableEur = 0;
      let payableVes = 0;
      let payableUsd = 0;
      let payablePen = 0;
      let payableEur = 0;
      let pendingCount = 0;

      let periodProfitUsd = 0;
      let periodProfitVes = 0;
      let periodVolumeUsd = 0;
      let periodOpsCount = 0;
      let periodExpensesUsd = 0;

      const mr = this.state.marketRates || {};
      const costRate = Number(this.state.settings.costRate) || Number(mr.binance) || 58.2;
      const penUsdRate = Number(mr.penAsk) || Number(mr.penBid) || 3.5;
      const eurUsdRate = Number(mr.eurAsk) || Number(mr.eurBid) || 0.94;

      this.state.transactions.forEach((tx) => {
        if (tx.status === 'anulado') return;

        // Cuentas por cobrar / pagar activas (siempre globales)
        if (tx.kind === 'remesa') {
          if (!tx.collected) {
            pendingCount++;
            if (tx.currencyIn === 'VES') {
              receivableVes += Number(tx.amountIn) || 0;
            } else if (tx.currencyIn === 'PEN') {
              receivablePen += Number(tx.amountIn) || 0;
            } else if (tx.currencyIn === 'EUR') {
              receivableEur += Number(tx.amountIn) || 0;
            } else {
              receivableUsd += (Number(tx.amountIn) || 0) + (Number(tx.feeUsd) || 0);
            }
          }
          if (!tx.paidOut) {
            if (tx.collected) pendingCount++;
            if (tx.currencyOut === 'VES') {
              payableVes += Number(tx.amountOut) || 0;
            } else if (tx.currencyOut === 'PEN') {
              payablePen += Number(tx.amountOut) || 0;
            } else if (tx.currencyOut === 'EUR') {
              payableEur += Number(tx.amountOut) || 0;
            } else {
              payableUsd += Number(tx.amountOut) || 0;
            }
          }
        }

        // Filtro por periodo para ganancias y volumen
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
          if (tx.currencyIn === 'VES') {
            periodVolumeUsd += (Number(tx.amountOut) || 0);
          } else if (tx.currencyIn === 'PEN') {
            periodVolumeUsd += (Number(tx.amountIn) || 0) / penUsdRate;
          } else if (tx.currencyIn === 'EUR') {
            periodVolumeUsd += (Number(tx.amountIn) || 0) / eurUsdRate;
          } else {
            periodVolumeUsd += (Number(tx.amountIn) || 0);
          }
        } else if (tx.kind === 'ajuste') {
          periodProfitUsd += Number(tx.profitUsd) || 0;
          periodProfitVes += Number(tx.profitVes) || 0;
          if ((Number(tx.profitUsd) || 0) < 0) {
            periodExpensesUsd += Math.abs(Number(tx.profitUsd) || 0);
          }
        }
      });

      const vesInUsdEquivalent = costRate > 0 ? totalVesLiquidity / costRate : 0;
      const penInUsdEquivalent = penUsdRate > 0 ? totalPenLiquidity / penUsdRate : 0;
      const eurInUsdEquivalent = eurUsdRate > 0 ? totalEurLiquidity / eurUsdRate : 0;
      const estimatedPatrimonyUsd =
        totalUsdLiquidity +
        vesInUsdEquivalent +
        penInUsdEquivalent +
        eurInUsdEquivalent +
        receivableUsd +
        (receivableVes / costRate) +
        (receivablePen / penUsdRate) +
        (receivableEur / eurUsdRate) -
        (payableVes / costRate) -
        (payablePen / penUsdRate) -
        (payableEur / eurUsdRate) -
        payableUsd;

      return {
        totalUsdLiquidity: round2(totalUsdLiquidity),
        totalVesLiquidity: round2(totalVesLiquidity),
        totalPenLiquidity: round2(totalPenLiquidity),
        totalEurLiquidity: round2(totalEurLiquidity),
        vesInUsdEquivalent: round2(vesInUsdEquivalent),
        penInUsdEquivalent: round2(penInUsdEquivalent),
        eurInUsdEquivalent: round2(eurInUsdEquivalent),
        receivableUsd: round2(receivableUsd),
        receivableVes: round2(receivableVes),
        receivablePen: round2(receivablePen),
        receivableEur: round2(receivableEur),
        payableVes: round2(payableVes),
        payableUsd: round2(payableUsd),
        payablePen: round2(payablePen),
        payableEur: round2(payableEur),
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
        const [dolarRes, binanceRes, penRes, eurosRes, eurUsdtRes] = await Promise.allSettled([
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
        color: currency === 'VES' ? 'brand' : currency === 'USDT' ? 'warning' : currency === 'PEN' ? 'success' : 'info'
      };
      this.state.accounts.push(newAcc);
      this.notify();
      return newAcc;
    },

    deleteAccount(accountId) {
      this.state.accounts = this.state.accounts.filter((a) => a.id !== accountId);
      this.notify();
    },

    adjustAccountBalance({ accountId, newBalance, reason, isOperationalExpense }) {
      const acc = this.getAccount(accountId);
      if (!acc) throw new Error('Cuenta no encontrada');

      const target = round2(Number(newBalance) || 0);
      const diff = round2(target - acc.balance);
      if (diff === 0) return null;

      acc.balance = target;
      const mr = this.state.marketRates || {};
      const costRate = Number(this.state.settings.costRate) || Number(mr.binance) || 58.2;
      const penUsdRate = Number(mr.penAsk) || Number(mr.penBid) || 3.5;
      const eurUsdRate = Number(mr.eurAsk) || Number(mr.eurBid) || 0.94;

      let profitUsd = 0;
      let profitVes = 0;
      if (isOperationalExpense) {
        if (acc.currency === 'VES') {
          profitVes = diff;
          profitUsd = round2(diff / costRate);
        } else if (acc.currency === 'PEN') {
          profitUsd = round2(diff / penUsdRate);
          profitVes = round2(profitUsd * costRate);
        } else if (acc.currency === 'EUR') {
          profitUsd = round2(diff / eurUsdRate);
          profitVes = round2(profitUsd * costRate);
        } else {
          profitUsd = diff;
          profitVes = round2(diff * costRate);
        }
      }

      const tx = {
        id: 'AJ-' + Math.floor(10000 + Math.random() * 90000),
        kind: 'ajuste',
        createdAt: new Date().toISOString().slice(0, 19),
        clientId: null,
        clientName: diff > 0 ? `Ingreso / Ajuste en ${acc.name}` : `Egreso / Ajuste en ${acc.name}`,
        recipientInfo: reason || 'Ajuste manual de saldo en caja/banco',
        amountIn: diff > 0 ? Math.abs(diff) : 0,
        currencyIn: acc.currency,
        feeUsd: 0,
        accountInId: diff > 0 ? acc.id : null,
        collected: true,
        refIn: 'AJUSTE',
        sellRate: costRate,
        costRate: costRate,
        amountOut: diff < 0 ? Math.abs(diff) : 0,
        currencyOut: acc.currency,
        accountOutId: diff < 0 ? acc.id : null,
        paidOut: true,
        refOut: 'AJUSTE',
        profitUsd,
        profitVes,
        status: 'cuadrado',
        notes: reason || 'Ajuste contable registrado por el operador.'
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
      if (accIn.currency === 'VES' && accOut.currency !== 'VES') {
        impliedRate = round2(inVal / outVal);
        rateUnit = `VES/${accOut.currency}`;
      } else if (accOut.currency === 'VES' && accIn.currency !== 'VES') {
        impliedRate = round2(outVal / inVal);
        rateUnit = `VES/${accIn.currency}`;
      } else if (accIn.currency === 'PEN' && accOut.currency !== 'PEN') {
        impliedRate = round2(inVal / outVal);
        rateUnit = `PEN/${accOut.currency}`;
      } else if (accOut.currency === 'PEN' && accIn.currency !== 'PEN') {
        impliedRate = round2(outVal / inVal);
        rateUnit = `PEN/${accIn.currency}`;
      } else if (accIn.currency === 'EUR' && accOut.currency !== 'EUR') {
        impliedRate = round2(inVal / outVal);
        rateUnit = `EUR/${accOut.currency}`;
      } else if (accOut.currency === 'EUR' && accIn.currency !== 'EUR') {
        impliedRate = round2(outVal / inVal);
        rateUnit = `EUR/${accIn.currency}`;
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
      const matchesGroup = (accCurr, expectedCurr) => (
        expectedCurr === 'USD' || expectedCurr === 'USDT'
          ? (accCurr === 'USD' || accCurr === 'USDT')
          : accCurr === expectedCurr
      );
      if (!matchesGroup(accIn.currency, dirIn)) {
        throw new Error(`La cuenta de entrada debe ser en ${dirIn} (elegiste ${accIn.currency}).`);
      }
      if (!matchesGroup(accOut.currency, dirOut)) {
        throw new Error(`La cuenta de salida debe ser en ${dirOut} (elegiste ${accOut.currency}).`);
      }

      const calc = this.calculateRemittance({
        direction,
        amountIn,
        feeUsd,
        sellRate,
        costRate
      });

      const isUsdIn = direction === 'USD_TO_VES' || direction === 'USD_TO_PEN' || direction === 'USD_TO_EUR';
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
      const expectedIn = (tx.currencyIn === 'USD' || tx.currencyIn === 'USDT')
        ? (accIn.currency === 'USD' || accIn.currency === 'USDT')
        : accIn.currency === tx.currencyIn;
      if (!expectedIn) {
        throw new Error(`La cuenta de cobro debe ser en ${tx.currencyIn}.`);
      }

      const creditAmount = (tx.currencyIn === 'VES' || tx.currencyIn === 'PEN' || tx.currencyIn === 'EUR')
        ? round2(tx.amountIn)
        : round2(tx.amountIn + (tx.feeUsd || 0));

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
      const expectedOut = (tx.currencyOut === 'USD' || tx.currencyOut === 'USDT')
        ? (accOut.currency === 'USD' || accOut.currency === 'USDT')
        : accOut.currency === tx.currencyOut;
      if (!expectedOut) {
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
          const creditAmount = tx.kind === 'remesa' && tx.currencyIn !== 'VES' && tx.currencyIn !== 'PEN' && tx.currencyIn !== 'EUR'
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
