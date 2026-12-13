import React from "react";

const DocsConfig = {
  project: {
    link: "https://github.com/CrisIsla/er",
  },
  docsRepositoryBase: "https://github.com/CrisIsla/er/tree/main",
  logo: <span style={{ fontWeight: 800 }}>ERdoc Playground</span>,
  useNextSeoProps: () => ({
    titleTemplate: "%s",
  }),
  footer: {
    text: (
      <span>
        MIT {new Date().getFullYear()} ©{" "}
        <a href="https://github.com/CrisIsla/er" target="_blank">
          ERdoc Playground
        </a>
        .
      </span>
    ),
  },
};

export default DocsConfig;
