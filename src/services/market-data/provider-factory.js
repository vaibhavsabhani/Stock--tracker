/**
 * Provider Factory
 * Instantiates the appropriate market data provider based on user settings
 */

import { PROVIDERS } from "../../utils/constants.js";
import { LiveIndiaProvider } from "./live-india-provider.js";
import { YahooFinanceProvider } from "./yahoo-provider.js";
import { NseIndiaProvider } from "./nse-provider.js";
import { AlphaVantageProvider } from "./alpha-vantage-provider.js";
import { TwelveDataProvider } from "./twelve-data-provider.js";
import { GrowwProvider } from "./groww-provider.js";
import { CustomEndpointProvider } from "./custom-endpoint-provider.js";

/**
 * Creates and returns the active provider instance
 *
 * @param {object} settings
 * @returns {import('./base-provider.js').MarketDataProvider}
 */
export function createProvider(settings = {}) {
  const providerType = settings.provider || PROVIDERS.LIVE;

  switch (providerType) {
    case PROVIDERS.LIVE:
      return new LiveIndiaProvider(settings);

    case PROVIDERS.NSE:
      return new NseIndiaProvider(settings);

    case PROVIDERS.ALPHA_VANTAGE:
      return new AlphaVantageProvider(settings);

    case PROVIDERS.TWELVE_DATA:
      return new TwelveDataProvider(settings);

    case PROVIDERS.GROWW:
      return new GrowwProvider(settings);

    case PROVIDERS.CUSTOM:
      return new CustomEndpointProvider(settings);

    case PROVIDERS.YAHOO:
    default:
      return new YahooFinanceProvider(settings);
  }
}
