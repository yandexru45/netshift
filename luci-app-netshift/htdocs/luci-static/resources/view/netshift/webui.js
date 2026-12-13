"use strict";
"require baseclass";
"require form";
"require view.netshift.main as main";

function createWebUIContent(webuiSection) {
  const o = webuiSection.option(form.DummyValue, "_webui");

  o.render = function () {
    return Promise.resolve(
      E("div", { class: "cbi-value" }, [main.WebUITab.render()]),
    );
  };
}

const EntryPoint = {
  createWebUIContent,
};

return baseclass.extend(EntryPoint);
