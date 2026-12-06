/* Minimal provider for leaf components of the Onboarding Tour page: next-intl with the
   `onboarding` and `common` namespaces, no QueryClient and no fetch. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import onboarding from "../../messages/en/onboarding.json";
import common from "../../messages/en/common.json";

export function renderIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" now={new Date()} timeZone="UTC" messages={{ onboarding, common }}>
      {ui}
    </NextIntlClientProvider>,
  );
}
