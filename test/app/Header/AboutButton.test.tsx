/**
 * The dialog behind the header's info button, which says whose work the app is.
 *
 * The sentence is put together from pieces (the words of each language around
 * a list of names), so what is checked is what somebody reads once the pieces
 * are joined.
 */

import "@testing-library/jest-dom";
import { ChakraProvider } from "@chakra-ui/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import AboutButton from "../../../src/app/components/Header/AboutButton";
import en from "../../../src/locales/en.json";
import es from "../../../src/locales/es.json";

const MESSAGES = { en, es };

/** Opens the dialog in one of the app's languages and returns it. */
const openAbout = (locale: keyof typeof MESSAGES) => {
  render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
      <ChakraProvider>
        <AboutButton />
      </ChakraProvider>
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  return screen.getByRole("dialog");
};

describe("the About dialog", () => {
  it("names everybody who developed the app, each with a link to their profile", () => {
    const dialog = openAbout("en");
    const links = Array.from(dialog.querySelectorAll("a[href]")).map((link) => [
      link.textContent,
      link.getAttribute("href"),
    ]);
    expect(links).toEqual([
      ["Matías López", "https://github.com/matias-lg/"],
      ["Kathleen Köhler", "https://github.com/kathleenkohler/"],
      ["Cristóbal Isla", "https://github.com/CrisIsla/"],
    ]);
  });

  it("reads as one sentence in English", () => {
    expect(openAbout("en")).toHaveTextContent(
      "Developed by Matías López, Kathleen Köhler and Cristóbal Isla as part of their graduation projects at Universidad de Chile.",
    );
  });

  it("reads as one sentence in Spanish", () => {
    expect(openAbout("es")).toHaveTextContent(
      "Desarrollado por Matías López, Kathleen Köhler y Cristóbal Isla como parte de sus trabajos de título en la Universidad de Chile.",
    );
  });
});
