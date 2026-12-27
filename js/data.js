/**
 * RemesApp Contable — Estado Inicial Limpio (Sin datos de prueba)
 */
(function () {
  window.RemesApp = window.RemesApp || {};

  window.RemesApp.getDefaultState = function () {
    return {
      settings: {
        businessName: 'REMESAS TORRES',
        operatorName: 'OPERADOR',
        operatorRole: 'Libro Mayor · USD / VES',
        sellRate: 990.00,              // Tasa Remesas Torres fijada temporalmente en 990 Bs
        costRate: 0.00,                // Se actualiza en vivo desde Binance P2P (CriptoYa)
        autoRateMode: 'manual',        // 'bcv_paralelo' | 'paralelo_spread' | 'manual'
        rate990PresetApplied: true,
        autoSpreadPct: 5.0,
        defaultFeeUsd: 0.00,
        dailyGoalUsd: 150.00
      },
      marketRates: {
        oficial: null,
        oficialDate: null,
        paralelo: null,
        paraleloDate: null,
        binance: null,
        binanceAsk: null,
        binanceDate: null,
        penBid: null,
        penAsk: null,
        penDate: null,
        penVesBcv: null,
        penVesCost: null,
        eurBcv: null,
        eurParalelo: null,
        eurDate: null,
        eurBid: null,
        eurAsk: null,
        eurVesCost: null,
        copBid: null,
        copAsk: null,
        crcBid: null,
        crcAsk: null,
        clpBid: null,
        clpAsk: null,
        lastSyncAt: null,
        status: 'idle'
      },
      accounts: [],
      clients: [],
      transactions: [],
      closures: []
    };
  };
})();
