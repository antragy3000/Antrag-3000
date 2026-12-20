import { mount } from "svelte";
import "./tokens.css";
import "./stil.css";
import App from "./App.svelte";
import { fensterZoomSperren } from "./lib/zoomgeste.js";

fensterZoomSperren(window);

mount(App, { target: document.getElementById("app") });
