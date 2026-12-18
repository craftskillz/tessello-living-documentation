// The View: the Active Project's Tree, the open Document, and its editor.

import { connect } from "@tessello/sdk";
import { mount } from "svelte";
import { setLocale } from "../lib/i18n.ts";
import "../lib/base.css";
import "../lib/fonts.css";
import "../lib/document.css";
import { applyTheme } from "../lib/theme.ts";
import View from "./View.svelte";

const host = await connect();
setLocale(host.context.locale);
document.documentElement.lang = host.context.locale;
applyTheme(host.context.theme);
host.onThemeChange(applyTheme);

mount(View, { target: document.body, props: { host } });
