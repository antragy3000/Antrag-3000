import { mount } from "svelte";
import "../src/tokens.css";
import "../src/stil.css";
import Gast from "./Gast.svelte";
import { fensterZoomSperren } from "../src/lib/zoomgeste.js";

fensterZoomSperren(window);
mount(Gast, { target: document.getElementById("app") });
