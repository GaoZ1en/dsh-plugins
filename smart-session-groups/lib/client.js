/*! Derived from @deepseek-ai/dsh-client-ui-workspace 0.2.2-rc.1.
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
window.__ModuleLoader__.load({
	id: "@koishi/dsh-smart-session-groups",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react = require("react");
		let _deepseek_ai_dsh_client_store = require("@deepseek-ai/dsh-client-store");
		let _deepseek_ai_cordis = require("@deepseek-ai/cordis");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region lib/types/client/session-actions/SessionMenu.js
		/** Legacy external Session contributions shared by the row, header, and More trigger. */
		/** @param props - captured Session and the existing extension position. @returns legacy component contributions. */
		function SessionMenu({ target, dismiss, renderSlot }) {
			const hookContext = (0, react.useMemo)(() => [true, (open) => {
				if (!open) dismiss();
			}], [dismiss]);
			if (target.kind !== "session") return null;
			return renderSlot("sidebar.workspaces.session.menu.item", target.value, { hookContext });
		}
		//#endregion
		//#region lib/types/client/contract/slots.js
		/**
		* Bind the row's render occurrence into the entries' `useMenuOpenState` hook:
		* the owner supplies its open-state pair as the occurrence's `hookContext`,
		* and the hook hands that pair back.
		* @param _standard - framework standard props (unused).
		* @param state - the menu's open-state pair from the render occurrence.
		* @returns the hook the entry calls.
		*/
		const menuOpenStateFactory = (_standard, state) => () => state;
		//#endregion
		//#region lib/types/client/shortcuts.js
		/**
		* Create the private browser request source shared by commands and controls.
		* @returns observable state and its complete mutation callbacks.
		*/
		function createWorkspaceShortcutControls() {
			const state = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({
				searchRequest: 0,
				addRequested: false,
				directoryBusy: false,
				renameTarget: null
			});
			return {
				state,
				search: () => {
					state.set({
						...state.getSnapshot(),
						searchRequest: state.getSnapshot().searchRequest + 1
					});
				},
				add: () => {
					state.set(state.getSnapshot().directoryBusy ? state.getSnapshot() : {
						...state.getSnapshot(),
						addRequested: true
					});
				},
				closeAdd: () => {
					state.set({
						...state.getSnapshot(),
						addRequested: false
					});
				},
				directoryBusy: (busy) => {
					state.set({
						...state.getSnapshot(),
						directoryBusy: busy
					});
				},
				rename: (sessionId, currentTitle) => {
					state.set({
						...state.getSnapshot(),
						renameTarget: {
							sessionId,
							currentTitle
						}
					});
				},
				closeRename: () => {
					state.set({
						...state.getSnapshot(),
						renameTarget: null
					});
				}
			};
		}
		/**
		* Register navigation commands against the existing workspace owner.
		* Rename requires a nonblank main Conversation with no modal other than the navigation drawer obscuring it.
		* @param ctx - plugin context with the shortcut, locale, and model services.
		* @param navigation - session creation and forking from the pointer controls' navigation service.
		* @param controls - browser-owned opening requests.
		* @param archiveSession - shared archive action, including running-work confirmation and notices.
		* @param reportForkFailure - publish a classified failure through the frame-wide notice channel.
		*/
		function installWorkspaceShortcuts(ctx, navigation, controls, archiveSession, reportForkFailure) {
			const t = ctx.locale.bind("workspace");
			const current = () => Object.values(ctx.sessions.list.getSnapshot().byId).find((row) => (row.retainedBy.mainView ?? 0) > 0);
			const addReason = () => ctx.slots.entries("sidebar.workspaces.directoryFlow").length === 0 ? t("shortcut.noPicker") : controls.state.getSnapshot().directoryBusy ? t("shortcut.directoryBusy") : null;
			const register = (id, label, aliases, code, modifiers, webModifiers, resolve) => {
				ctx.effect(() => ctx.shortcuts.register({
					id,
					label,
					aliases,
					defaults: {
						"desktop:macos": {
							code,
							modifiers
						},
						"desktop:windows": {
							code,
							modifiers
						},
						"desktop:linux": {
							code,
							modifiers
						},
						"web:macos": {
							code,
							modifiers: webModifiers
						},
						"web:windows": {
							code,
							modifiers: webModifiers
						}
					},
					regions: ["page", "editable"],
					modals: ["sidebar"],
					resolve
				}), `ui-workspace: ${id}`);
			};
			register("session.new", () => t("session.new"), ["new session", "new chat"], "KeyN", ["primary"], ["primary", "alt"], () => ({
				status: "handled",
				run: () => {
					navigation.startSession();
				}
			}));
			register("session.search", () => t("search.sessions.aria"), ["search sessions"], "KeyK", ["primary"], ["primary", "alt"], () => ({
				status: "handled",
				run: controls.search
			}));
			register("workspace.add", () => t("workspace.add"), ["add workspace", "open folder"], "KeyO", ["primary"], ["primary", "alt"], () => {
				const reason = addReason();
				return reason === null ? {
					status: "handled",
					run: controls.add
				} : {
					status: "blocked",
					reason
				};
			});
			register("session.rename", () => t("rename.session.title"), ["rename session"], "KeyG", ["primary", "alt"], ["primary", "alt"], (context) => {
				const target = current();
				return target === void 0 || target.blank || context.modal !== null && context.modal !== "sidebar" || ctx.layout.panelInfo.getSnapshot().activePanelId !== null ? {
					status: "blocked",
					reason: t("shortcut.noSession")
				} : {
					status: "handled",
					run: () => {
						controls.rename(target.id, target.title?.trim() ?? "");
					}
				};
			});
			register("session.fork", () => t("menu.fork"), ["fork session"], "KeyF", ["primary", "alt"], ["primary", "shift"], () => {
				const target = current();
				if (target === void 0) return {
					status: "blocked",
					reason: t("shortcut.noSession")
				};
				if (target.blank) return {
					status: "blocked",
					reason: t("shortcut.noCompletedTurn")
				};
				return {
					status: "handled",
					run: () => {
						navigation.forkSession(target.id).catch((error) => {
							const unavailable = error instanceof Error && error.name === "SessionForkError" && error.rpcError.code === "session/fork-unavailable";
							reportForkFailure(unavailable ? "unavailable" : "failed");
							if (!unavailable) console.warn("session fork rejected:", error);
						});
					}
				};
			});
			register("session.archive", () => t("menu.archiveSession"), ["archive session"], "KeyA", ["primary", "shift"], ["primary", "alt"], () => {
				const target = current();
				return target === void 0 ? {
					status: "blocked",
					reason: t("shortcut.noSession")
				} : {
					status: "handled",
					run: () => {
						archiveSession(target.id);
					}
				};
			});
		}
		//#endregion
		//#region ../../util/values/src/partial-json.ts
		/**
		* Lazily scanned view of one JSON object's top-level fields, built from text
		* that may still be streaming or from an already parsed object. Nothing is
		* scanned until a reader asks; the view remembers every question it answered
		* and reports changed answers when the owner refreshes for publication.
		* Used for model tool-call arguments: a row reads the fields it
		* cares about at whatever granularity it displays, at every stage of the call.
		* @module @deepseek-ai/dsh-util-values/src/partial-json
		*/
		const SIMPLE_ESCAPES = {
			"\"": "\"",
			"\\": "\\",
			"/": "/",
			b: "\b",
			f: "\f",
			n: "\n",
			r: "\r",
			t: "	"
		};
		const CONTENT_ESCAPE = /[\\\u0000-\u001f]/u;
		function isWhitespace(c) {
			return c === " " || c === "\n" || c === "\r" || c === "	";
		}
		function isHex(c) {
			return c >= "0" && c <= "9" || c >= "a" && c <= "f" || c >= "A" && c <= "F";
		}
		(class PartialArguments {
			/** The view of a call with no arguments available. */
			static EMPTY = PartialArguments.fromObject({});
			/**
			* View finished argument text without scanning it until a reader asks.
			* @param text - the complete argument JSON text.
			* @returns a sealed view.
			*/
			static fromText(text) {
				const view = new PartialArguments();
				view.append(text);
				view.sealed = true;
				return view;
			}
			/**
			* View an already parsed argument payload, such as a PTC dispatch object.
			* @param value - the parsed argument value.
			* @returns a sealed view; a non-object payload has no fields.
			*/
			static fromObject(value) {
				const view = new PartialArguments();
				view.object = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
				view.sealed = true;
				return view;
			}
			/**
			* The source: text so far or a parsed object, plus whether it can still grow.
			* These are the only enumerable fields, so two views over the same source
			* compare equal structurally however far each has been read.
			*/
			chunks = [];
			object;
			sealed = false;
			#ends = [];
			#size = 0;
			#consumed = 0;
			#mode = "root";
			#escape = false;
			#keyStart = 0;
			#keyEscaped = false;
			#key = "";
			#current = null;
			#nestedEnds = [];
			#nestedInString = false;
			#invalidAt;
			#invalidValue = false;
			#entries = /* @__PURE__ */ new Map();
			#order = [];
			#reads = /* @__PURE__ */ new Map();
			/** Whether this view rejects further appends; does not scan text or register reads. */
			get isSealed() {
				return this.sealed;
			}
			/** Whether indexing or a content read found invalid JSON; unread value contents are not validated. */
			get invalid() {
				this.scan();
				return this.#mode === "invalid" || this.#invalidValue;
			}
			/**
			* Retain streamed argument text without scanning or comparing observed answers.
			* @param fragment - the text following every fragment appended before.
			*/
			append(fragment) {
				if (this.sealed) throw new Error("PartialArguments: cannot append to a sealed view");
				if (fragment.length === 0) return;
				this.chunks.push(fragment);
				this.#size += fragment.length;
				this.#ends.push(this.#size);
			}
			/**
			* Reconcile a streamed prefix with authoritative complete text without joining the fragments.
			* @param text - the final argument text, which replaces missing or conflicting deltas.
			* @returns this view sealed with its caches retained when every character matches; otherwise a new sealed view.
			*/
			settle(text) {
				if (this.object !== void 0 || text.length !== this.#size) return PartialArguments.fromText(text);
				let offset = 0;
				for (const chunk of this.chunks) {
					if (!text.startsWith(chunk, offset)) return PartialArguments.fromText(text);
					offset += chunk.length;
				}
				this.chunks = text.length === 0 ? [] : [text];
				this.#ends = text.length === 0 ? [] : [text.length];
				this.sealed = true;
				return this;
			}
			/**
			* Compare observed answers and advance their publication baseline. Unread views remain unscanned.
			* @returns whether any observed answer changed since its first read or the preceding refresh.
			*/
			refresh() {
				if (this.#reads.size === 0) return false;
				this.scan();
				let changed = false;
				let completions = false;
				for (const read of this.#reads.values()) {
					if (read.completion) {
						completions = true;
						continue;
					}
					changed = this.refreshRead(read) || changed;
				}
				if (completions) {
					for (const read of this.#reads.values()) if (read.completion) changed = this.refreshRead(read) || changed;
				}
				if (this.sealed) this.#reads.clear();
				return changed;
			}
			refreshRead(read) {
				const now = read.answer();
				if (Object.is(now, read.last)) return false;
				read.last = now;
				return true;
			}
			/**
			* Check whether no further fields can arrive.
			* @returns whether the outer object closed, indexing failed, or the view is sealed; unread values are not validated.
			*/
			closed() {
				return this.remember("closed", "", () => this.closedNow());
			}
			/**
			* List discovered fields in first-appearance order.
			* @returns top-level keys seen so far, in first-appearance order.
			*/
			keys() {
				return this.remember("keys", "", () => this.keysNow(), (keys) => keys.length);
			}
			/**
			* Check whether a top-level field has appeared.
			* @param key - argument name.
			* @returns whether the field has appeared (a string opened or another value began).
			*/
			has(key) {
				return this.remember("has", key, () => this.hasNow(key));
			}
			/**
			* Check whether a field's closing delimiter has arrived, without validating its contents.
			* @param key - argument name.
			* @returns whether its delimiter arrived and no content reader has reported an error for this value.
			*/
			complete(key) {
				return this.remember("complete", key, () => this.completeNow(key));
			}
			/**
			* Read string length without materializing its text.
			* @param key - argument name.
			* @param options - change granularity for a streaming string.
			* @returns decoded UTF-16 length of the string field so far; undefined when absent or not a string.
			*/
			stringLength(key, options) {
				const step = Math.max(1, Math.floor(options?.step ?? 1));
				const offset = options?.offset ?? 0;
				return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key), (length) => length === void 0 ? void 0 : Math.ceil((length + offset) / step));
			}
			/**
			* Check a string against a decoded UTF-16 length limit without materializing it.
			* @param key - argument name.
			* @param maxLength - decoded UTF-16 limit, floored to at least zero.
			* @returns whether the string is longer than the limit; false when absent or not a string.
			*/
			stringExceeds(key, maxLength) {
				const limit = Math.max(0, Math.floor(maxLength));
				return this.remember(`exceeds:${limit}`, key, () => (this.lengthNow(key, limit + 1) ?? 0) > limit);
			}
			/**
			* Read a decoded string, including a streaming prefix.
			* @param key - argument name.
			* @returns the string field's decoded text so far; undefined when absent or not a string.
			*/
			text(key) {
				return this.remember("text", key, () => this.textNow(key));
			}
			/**
			* Read at most the first decoded UTF-16 units of a string.
			* @param key - argument name.
			* @param maxLength - maximum decoded UTF-16 length, floored to at least one.
			* @returns the bounded string prefix; undefined when absent or not a string.
			*/
			textPrefix(key, maxLength) {
				const limit = Math.max(1, Math.floor(maxLength));
				return this.remember(`prefix:${limit}`, key, () => this.textPrefixNow(key, limit));
			}
			/**
			* Read a completed non-string argument.
			* @param key - argument name.
			* @returns the parsed non-string value once it closed; undefined while open, absent, or a string.
			*/
			value(key) {
				return this.remember("value", key, () => this.valueNow(key));
			}
			/** Answer a question and, on a streaming view, remember it for change detection. */
			remember(kind, key, read, comparison) {
				this.scan();
				const result = read();
				if (!this.sealed) {
					const id = `${kind}/${key}`;
					if (!this.#reads.has(id)) this.#reads.set(id, {
						completion: kind === "complete",
						answer: comparison === void 0 ? read : () => comparison(read()),
						last: comparison === void 0 ? result : comparison(result)
					});
				}
				return result;
			}
			closedNow() {
				return this.sealed || this.#mode === "closed" || this.#mode === "invalid";
			}
			keysNow() {
				return this.object === void 0 ? this.#order : Object.keys(this.object);
			}
			hasNow(key) {
				return this.object === void 0 ? this.#entries.has(key) : Object.hasOwn(this.object, key);
			}
			completeNow(key) {
				if (this.object !== void 0) return Object.hasOwn(this.object, key);
				const entry = this.#entries.get(key);
				return entry !== void 0 && entry.end >= 0 && (entry.kind === "string" ? entry.invalidAt === void 0 : !entry.invalid);
			}
			lengthNow(key, limit = Number.POSITIVE_INFINITY) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field.length : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				if (entry.text !== void 0 && entry.text.at === entry.end) return entry.text.length;
				const read = entry.length ??= {
					at: entry.start,
					length: 0,
					text: ""
				};
				this.readString(entry, read, limit, false);
				return read.length;
			}
			textNow(key) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				if (entry.text === void 0 && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === void 0) {
					let text;
					try {
						text = JSON.parse(`"${this.slice(entry.start, entry.end)}"`);
					} catch (_error) {}
					if (text !== void 0) entry.text = {
						at: entry.end,
						length: text.length,
						text
					};
				}
				const read = entry.text ??= {
					at: entry.start,
					length: 0,
					text: ""
				};
				this.readString(entry, read, Number.POSITIVE_INFINITY, true);
				return read.text;
			}
			textPrefixNow(key, maxLength) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field.slice(0, maxLength) : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				const prefixes = entry.prefixes ??= /* @__PURE__ */ new Map();
				let read = prefixes.get(maxLength);
				if (read === void 0) {
					read = {
						at: entry.start,
						length: 0,
						text: ""
					};
					prefixes.set(maxLength, read);
				}
				this.readString(entry, read, maxLength, true);
				return read.text;
			}
			valueNow(key) {
				if (this.object !== void 0) {
					if (!Object.hasOwn(this.object, key)) return void 0;
					const field = this.object[key];
					return typeof field === "string" ? void 0 : field;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "value" || entry.end < 0 || entry.invalid) return void 0;
				if (entry.parsed === void 0) try {
					entry.parsed = JSON.parse(this.slice(entry.start, entry.end));
				} catch (_error) {
					entry.invalid = true;
					this.#invalidValue = true;
				}
				return entry.parsed;
			}
			chunkAt(at) {
				let low = 0;
				let high = this.#ends.length;
				while (low < high) {
					const mid = low + high >>> 1;
					if (this.#ends[mid] <= at) low = mid + 1;
					else high = mid;
				}
				return low;
			}
			/** Materialize only a requested range, never the cumulative source. */
			slice(start, end) {
				if (start >= end) return "";
				const first = this.chunkAt(start);
				const last = this.chunkAt(end - 1);
				const base = first === 0 ? 0 : this.#ends[first - 1];
				if (first === last) return this.chunks[first].slice(start - base, end - base);
				const parts = [this.chunks[first].slice(start - base)];
				for (let i = first + 1; i < last; i++) parts.push(this.chunks[i]);
				parts.push(this.chunks[last].slice(0, end - this.#ends[last - 1]));
				return parts.join("");
			}
			readString(entry, read, limit, materialize) {
				const end = Math.min(entry.end < 0 ? this.#consumed : entry.end, entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY);
				if (!entry.needsDecoding) {
					const length = Math.min(end - read.at, limit - read.length);
					if (length <= 0) return;
					if (materialize) read.text += this.slice(read.at, read.at + length);
					read.at += length;
					read.length += length;
					return;
				}
				let chunkIndex = this.chunkAt(read.at);
				while (read.at < end && read.length < limit) {
					const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1];
					const chunk = this.chunks[chunkIndex];
					const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base));
					const boundary = remaining.search(CONTENT_ESCAPE);
					const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length);
					if (length > 0) {
						if (materialize) read.text += remaining.slice(0, length);
						read.at += length;
						read.length += length;
						if (read.at === base + chunk.length) chunkIndex++;
						continue;
					}
					const type = remaining.length > 1 ? remaining[1] : read.at + 1 < end ? this.chunks[chunkIndex + 1][0] : void 0;
					let decoded;
					let width = 2;
					if (remaining[0] === "\\" && type === void 0 && entry.end < 0) return;
					if (remaining[0] === "\\" && type === "u") {
						const hex = this.slice(read.at + 2, Math.min(end, read.at + 6));
						let valid = true;
						for (let i = 0; i < hex.length; i++) if (!isHex(hex[i])) valid = false;
						if (valid) {
							if (hex.length < 4 && entry.end < 0) return;
							if (hex.length === 4) decoded = String.fromCharCode(Number.parseInt(hex, 16));
						}
						width = 6;
					} else if (remaining[0] === "\\" && type !== void 0) decoded = SIMPLE_ESCAPES[type];
					if (decoded === void 0) {
						entry.invalidAt = read.at;
						this.#invalidValue = true;
						return;
					}
					if (materialize) read.text += decoded;
					read.length++;
					read.at += width;
					while (chunkIndex < this.chunks.length && read.at >= this.#ends[chunkIndex]) chunkIndex++;
				}
			}
			/** Locate new field ranges without decoding or parsing their contents. */
			scan() {
				if (this.object !== void 0 || this.#consumed === this.#size) return;
				for (let i = this.chunkAt(this.#consumed); i < this.chunks.length && this.#invalidAt === void 0; i++) {
					const pending = this.chunks[i];
					const base = i === 0 ? 0 : this.#ends[i - 1];
					for (let index = this.#consumed - base; index < pending.length && this.#mode !== "invalid"; index++) {
						if (this.#mode === "string" || this.#mode === "nested" && this.#nestedInString) {
							const end = this.stringBoundary(pending, index);
							this.#consumed += end - index;
							index = end;
							if (index === pending.length) break;
						}
						this.step(pending[index], this.#consumed);
						this.#consumed++;
					}
				}
			}
			/** Only raw quotes and their preceding backslash runs can terminate a string. */
			stringBoundary(fragment, start) {
				let at = start;
				while (true) {
					const quote = fragment.indexOf("\"", at);
					const end = quote < 0 ? fragment.length : quote;
					if (this.#mode === "string") {
						const entry = this.#current;
						if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end))) entry.needsDecoding = true;
					}
					let slashStart = end;
					while (slashStart > at && fragment[slashStart - 1] === "\\") slashStart--;
					const escaped = (end - slashStart) % 2 === 1 !== (slashStart === at && this.#escape);
					this.#escape = quote < 0 && escaped;
					if (quote < 0 || !escaped) return end;
					at = quote + 1;
				}
			}
			step(c, at) {
				switch (this.#mode) {
					case "root":
						if (isWhitespace(c)) return;
						if (c === "{") {
							this.#mode = "key-or-end";
							return;
						}
						this.fail();
						return;
					case "key-or-end":
						if (isWhitespace(c)) return;
						if (c === "}") {
							this.#mode = "closed";
							return;
						}
						if (c === "\"") {
							this.beginKey(at);
							return;
						}
						this.fail();
						return;
					case "key-only":
						if (isWhitespace(c)) return;
						if (c === "\"") {
							this.beginKey(at);
							return;
						}
						this.fail();
						return;
					case "key":
						this.stepKey(c, at);
						return;
					case "colon":
						if (isWhitespace(c)) return;
						if (c === ":") {
							this.#mode = "value";
							return;
						}
						this.fail();
						return;
					case "value":
						this.beginValue(c, at);
						return;
					case "string": {
						const entry = this.#current;
						entry.end = at;
						this.#current = null;
						this.#mode = "comma-or-end";
						return;
					}
					case "scalar":
						this.stepScalar(c, at);
						return;
					case "nested":
						this.stepNested(c, at);
						return;
					case "comma-or-end":
						if (isWhitespace(c)) return;
						if (c === ",") {
							this.#mode = "key-only";
							return;
						}
						if (c === "}") {
							this.#mode = "closed";
							return;
						}
						this.fail();
						return;
					case "closed":
						if (isWhitespace(c)) return;
						this.fail();
						return;
					/* v8 ignore next 2 -- scan() stops stepping once the view is invalid. */
					case "invalid": return;
					/* v8 ignore next 2 -- Every scanner mode has a handler above. */
					default: assertNever$1(this.#mode);
				}
			}
			fail() {
				this.#invalidAt = this.#consumed;
				this.#mode = "invalid";
				this.#current = null;
			}
			beginKey(at) {
				this.#mode = "key";
				this.#keyStart = at + 1;
				this.#keyEscaped = false;
				this.#escape = false;
			}
			stepKey(c, at) {
				if (c < " ") {
					this.fail();
					return;
				}
				if (this.#escape) {
					this.#escape = false;
					return;
				}
				if (c === "\\") {
					this.#escape = true;
					this.#keyEscaped = true;
					return;
				}
				if (c !== "\"") return;
				const raw = this.slice(this.#keyStart, at);
				if (this.#keyEscaped) try {
					this.#key = JSON.parse(`"${raw}"`);
				} catch (_error) {
					this.fail();
					return;
				}
				else this.#key = raw;
				this.#mode = "colon";
			}
			open(entry) {
				if (!this.#entries.has(this.#key)) this.#order.push(this.#key);
				this.#entries.set(this.#key, entry);
				this.#current = entry;
			}
			beginValue(c, at) {
				if (isWhitespace(c)) return;
				if (c === "\"") {
					this.open({
						kind: "string",
						start: at + 1,
						end: -1,
						needsDecoding: false,
						invalidAt: void 0,
						length: void 0,
						text: void 0,
						prefixes: void 0
					});
					this.#escape = false;
					this.#mode = "string";
					return;
				}
				if (c === "}" || c === "," || c === ":" || c === "]") {
					this.fail();
					return;
				}
				this.open({
					kind: "value",
					start: at,
					end: -1,
					parsed: void 0,
					invalid: false
				});
				if (c === "{" || c === "[") {
					this.#mode = "nested";
					this.#nestedEnds = [c === "{" ? "}" : "]"];
					this.#nestedInString = false;
					this.#escape = false;
					return;
				}
				this.#mode = "scalar";
			}
			stepScalar(c, at) {
				if (c !== "," && c !== "}" && !isWhitespace(c)) return;
				this.closeValue(at);
				this.#mode = c === "," ? "key-only" : c === "}" ? "closed" : "comma-or-end";
			}
			stepNested(c, at) {
				if (this.#nestedInString) {
					this.#nestedInString = false;
					return;
				}
				if (c === "\"") {
					this.#nestedInString = true;
					return;
				}
				if (c === "{" || c === "[") {
					this.#nestedEnds.push(c === "{" ? "}" : "]");
					return;
				}
				if (c === "}" || c === "]") {
					if (this.#nestedEnds.pop() !== c) {
						this.fail();
						return;
					}
					if (this.#nestedEnds.length === 0) {
						this.closeValue(at + 1);
						this.#mode = "comma-or-end";
					}
				}
			}
			closeValue(end) {
				const entry = this.#current;
				entry.end = end;
				this.#current = null;
			}
		});
		//#endregion
		//#region ../../util/values/src/index.ts
		/**
		* Mark an unreachable closed-union branch.
		* @param value - impossible value; an unhandled typed variant fails at the call site.
		* @param context - optional switch-site label included in the failure message.
		* @returns never; a runtime value that escaped its type always throws.
		*/
		function assertNever$1(value, context) {
			const rendered = JSON.stringify(value) ?? String(value);
			throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
		}
		//#endregion
		//#region ../../util/workspace-path/src/index.ts
		/** Whether a path uses a Windows drive or UNC prefix. */
		function isWindowsStylePath(value) {
			return /^[A-Za-z]:[/\\]/.test(value) || value.startsWith("\\\\");
		}
		/**
		* Abbreviate a POSIX home directory for display.
		* @param path - Absolute or already-short display path.
		* @param home - Host account home; absent skips abbreviation.
		* @returns `~` or `~/…` for the POSIX home and its descendants, otherwise `path`.
		*/
		function abbreviateHomePath(path, home) {
			if (home === void 0 || home === "") return path;
			if (isWindowsStylePath(path) || isWindowsStylePath(home)) return path;
			const root = home.replace(/\/+$/, "");
			if (root === "" || root === "/") return path;
			if (path.replace(/\/+$/, "") === root) return "~";
			if (path.startsWith(`${root}/`)) return `~${path.slice(root.length)}`;
			return path;
		}
		/**
		* Read the final non-empty segment of a Workspace path for display.
		* Workspace-label surfaces use this helper instead of deriving another basename.
		* @param path - Workspace directory path using POSIX or Windows separators.
		* @returns the final segment, or an empty string for a separator-only path.
		*/
		function workspaceTitleOf(path) {
			const trimmed = path.replace(/[/\\]+$/, "");
			const separator = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
			return trimmed.slice(separator + 1);
		}
		/**
		* Resolve the Workspace browser group that owns one Session.
		* @param workspaces - authoritative Workspace membership.
		* @param sessionId - Session whose browser group is required.
		* @returns owning Workspace id, or {@link UNGROUPED_KEY} when no Workspace accounts for it.
		*/
		function owningGroupKey(workspaces, sessionId) {
			return workspaces.find((workspace) => workspace.sessionIds.includes(sessionId))?.workspaceId ?? "";
		}
		function mainSessionId(list) {
			return Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
		}
		/**
		* Directory display label: basename of the path (both separators accepted).
		* Ungrouped-bucket fallback for surfaces without a workspace title.
		* @param cwd - directory path, or undefined for the ungrouped bucket.
		* @returns basename, the raw cwd when it has no basename, or an empty ungrouped marker.
		*/
		function workspaceLabel(cwd) {
			if (cwd === void 0 || cwd === "") return "";
			const base = workspaceTitleOf(cwd);
			return base !== "" ? base : cwd;
		}
		/**
		* Project known account members by current Session recency.
		* @param sessionIds - authoritative account membership.
		* @param summaries - current Session summaries; members without a summary are omitted until it arrives.
		* @returns known members newest first, with Session identity as the deterministic tie-break.
		*/
		function orderByRecency(sessionIds, summaries) {
			return sessionIds.flatMap((id) => {
				const summary = summaries[id];
				if (summary === void 0) return [];
				return [{
					id,
					rank: summary.updatedAt
				}];
			}).sort((a, b) => {
				if (a.rank !== b.rank) return b.rank - a.rank;
				return a.id < b.id ? -1 : 1;
			}).map((member) => member.id);
		}
		/**
		* Reconcile a browser-local manual order with current account membership.
		* Saved entries retain their relative order; new ordinary members follow them by recency.
		* @param memberIds - authoritative account membership.
		* @param savedOrder - previously saved browser-local order.
		* @param summaries - current Session metadata; unknown new members wait for their summaries.
		* @param rowState - global pin and archive membership; only account members can supplement the order.
		* @returns saved relative positions plus missing members ordered by pin, recency, and archive status.
		*/
		function reconcileManualOrder(memberIds, savedOrder, summaries, rowState) {
			const members = new Map(memberIds.map((id) => [id, id]));
			const included = /* @__PURE__ */ new Set();
			const ordered = [];
			for (const key of savedOrder ?? []) {
				const id = members.get(key);
				if (id === void 0 || included.has(key)) continue;
				ordered.push(id);
				included.add(key);
			}
			const archived = new Set(rowState?.archivedSessionIds);
			const pins = [];
			for (const sessionId of rowState?.pinnedSessionIds ?? []) {
				const id = members.get(sessionId);
				if (id === void 0 || included.has(id) || archived.has(id) || summaries[id] === void 0) continue;
				pins.push(id);
				included.add(id);
			}
			const ordinary = [];
			const archives = [];
			for (const id of orderByRecency([...members.values()].filter((id) => !included.has(id)), summaries)) if (archived.has(id)) archives.push(id);
			else ordinary.push(id);
			return [
				...pins,
				...ordered,
				...ordinary,
				...archives
			];
		}
		/**
		* Keep the selected provisional New Session ahead of either base order.
		* @param order - recency or reconciled manual order.
		* @param currentBlank - selected blank Session in this account, when present.
		* @returns a copy with the selected blank first and no duplicate slot.
		*/
		function pinCurrentBlank(order, currentBlank) {
			if (currentBlank === void 0) return [...order];
			return [currentBlank, ...order.filter((id) => id !== currentBlank)];
		}
		/**
		* Ordinary sessions are visible; among blank sessions, only the current one
		* is visible. Subagent children use their parent header catalog; archived
		* sessions follow the archived filter, while their accounting slots remain
		* either way so unarchiving restores position.
		*/
		function sessionVisible(session, current, archived, archivedFilter) {
			if (session.origin === "subagent") return false;
			if (session.blank && session.id !== current) return false;
			switch (archivedFilter) {
				case "default": return !archived.has(session.id);
				case "show": return true;
				case "only": return archived.has(session.id);
				/* v8 ignore next 2 -- closed-union backstop; only reached if the filter is forged */
				default: return assertNever$1(archivedFilter);
			}
		}
		/**
		* Keep the visible New Session placeholder first, then partition pinned and
		* ordinary rows without changing either partition's caller order.
		*/
		function sectionMembers(members, pinned, archived) {
			const placeholders = [];
			const leading = [];
			const rest = [];
			for (const member of members) if (member.blank) placeholders.push(member);
			else if (!archived.has(member.id) && pinned.has(member.id)) leading.push(member);
			else rest.push(member);
			return [
				...placeholders,
				...leading,
				...rest
			];
		}
		/**
		* A blank session is the selected Workspace's provisional New Session row;
		* its canonical title never enters search (blank rows are query-excluded)
		* and the renderer localizes its display label. Unnamed history also yields an
		* empty title for localization and does not match a directory-name title search.
		*/
		function sessionTitle(session) {
			return session.blank ? "" : session.title?.trim() ?? "";
		}
		/** Build one group without projecting session lineage into presentation. */
		function buildGroup(key, workspaceId, cwd, createdAt, label, members) {
			return {
				key,
				workspaceId,
				cwd,
				createdAt,
				label,
				sessions: [...members]
			};
		}
		/** Apply a stored Ungrouped order and append newly loose Sessions by recency. */
		function orderedUngrouped(members, stored, summaries) {
			const byId = new Map(members.map((session) => [session.id, session]));
			return (stored === void 0 ? orderByRecency(members.map((session) => session.id), summaries) : reconcileManualOrder(members.map((session) => session.id), stored, summaries)).flatMap((id) => {
				const session = byId.get(id);
				/* v8 ignore next -- ids are projected exclusively from the members used to build byId. */
				return session === void 0 ? [] : [session];
			});
		}
		/**
		* Group Sessions by Workspace: one group per caller-ordered entity, with
		* members resolved from caller-ordered sessionIds. Sessions outside every
		* Workspace trail in the browser-local Ungrouped order, which falls back to
		* recency before that order is initialized.
		*/
		function groupByWorkspace(list, workspaces, archived, archivedFilter, ungroupedOrder) {
			const current = mainSessionId(list);
			const groups = [];
			const accounted = /* @__PURE__ */ new Set();
			for (const workspace of workspaces) {
				const members = [];
				for (const id of workspace.sessionIds) {
					const summary = list.byId[id];
					if (summary === void 0) continue;
					accounted.add(id);
					if (!sessionVisible(summary, current, archived, archivedFilter)) continue;
					members.push(summary);
				}
				if (archivedFilter === "only" && members.length === 0) continue;
				groups.push(buildGroup(workspace.workspaceId, workspace.workspaceId, workspace.path, Date.parse(workspace.createdAt), workspace.title, members));
			}
			const stray = list.ids.map((id) => list.byId[id]).filter((s) => s !== void 0 && !accounted.has(s.id) && sessionVisible(s, current, archived, archivedFilter));
			if (stray.length > 0) groups.push(buildGroup("", void 0, void 0, void 0, "", orderedUngrouped(stray, ungroupedOrder, list.byId)));
			return groups;
		}
		/** Keep navigation presentation independent from domain-owned interaction objects. */
		function visiblePendingKind(kind) {
			switch (kind) {
				case "approval":
				case "plan-review":
				case "question": return kind;
				default: return;
			}
		}
		function runningChildCount(list, parentId, statuses) {
			return list.projectionsBySession[parentId]?.values.subagentCatalog?.reduce((count, child) => count + ((statuses.get(child.id)?.running ?? list.byId[child.id]?.running) === true ? 1 : 0), 0) ?? 0;
		}
		function sessionNode(s, list, statuses, pinned, archived) {
			const status = statuses.get(s.id);
			const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind);
			return {
				id: s.id,
				title: sessionTitle(s),
				blank: s.blank,
				running: status?.running ?? s.running,
				runningSubagentCount: runningChildCount(list, s.id, statuses),
				completed: status?.completionUnread === true,
				pinned: !archived.has(s.id) && pinned.has(s.id),
				archived: archived.has(s.id),
				updatedAt: s.updatedAt,
				...s.cwd === void 0 || s.cwd === "" ? {} : { cwd: s.cwd },
				...pendingInteraction === void 0 ? {} : { pendingInteraction }
			};
		}
		/**
		* Derive the workspace browser groups with every session as a top-level row.
		*
		* Every group shows, except that the archived-only filter drops groups
		* without visible members; sessions populate under expanded groups with
		* pinned rows leading in the selected local order. Blank sessions are
		* excluded except for the selected provisional New Session row; archived
		* sessions keep their slots and appear per the archived filter. Content
		* search lives outside this derivation (see {@link deriveSearchResults}).
		* @param list - sessions list snapshot (`mainView` retention feeds containsCurrent).
		* @param workspaces - real Workspaces in Host group order with caller-projected Session order.
		* @param rowState - registry-global pin and archive sets plus the archived filter.
		* @param statuses - unified UI status by Session.
		* @param view - local expansion arrays.
		* @returns group sections in render order.
		*/
		function deriveGroups(list, workspaces, rowState, statuses, view) {
			const archived = new Set(rowState.archivedSessionIds);
			const pinned = new Set(rowState.pinnedSessionIds);
			const expandedGroups = new Set(view.expandedGroups);
			const current = mainSessionId(list);
			const currentGroup = current === void 0 ? void 0 : owningGroupKey(workspaces, current);
			const groups = [];
			for (const g of groupByWorkspace(list, workspaces, archived, rowState.archivedFilter, view.ungroupedOrder)) {
				const expanded = expandedGroups.has(g.key);
				groups.push({
					key: g.key,
					workspaceId: g.workspaceId,
					cwd: g.cwd,
					createdAt: g.createdAt,
					label: g.label,
					sessionCount: g.sessions.length,
					expanded,
					containsCurrent: g.key === currentGroup,
					sessions: expanded ? sectionMembers(g.sessions, pinned, archived).map((session) => sessionNode(session, list, statuses, pinned, archived)) : []
				});
			}
			return groups;
		}
		/**
		* Select complete flat-list membership, independently of archive visibility.
		* @param list - sessions list snapshot.
		* @returns known ordinary Session ids, including archives and only the current blank.
		*/
		function sessionMemberIds(list) {
			return visibleSessionIds(list, [], "show");
		}
		/**
		* Select visible flat-list members without deriving row presentation or ordering.
		* @param list - sessions list snapshot.
		* @param archivedSessionIds - registry-global archive set.
		* @param archivedFilter - archived-row visibility choice.
		* @returns known visible Session ids in list order, including ordinary forks and only the current blank.
		*/
		function visibleSessionIds(list, archivedSessionIds, archivedFilter) {
			const archived = new Set(archivedSessionIds);
			const current = mainSessionId(list);
			return list.ids.filter((id) => {
				const s = list.byId[id];
				return s !== void 0 && sessionVisible(s, current, archived, archivedFilter);
			});
		}
		/**
		* Derive flat rows from the browser's complete ordered Session ids, with
		* pinned rows fronted ahead of the supplied order.
		* @param list - sessions list snapshot used to select the ids.
		* @param sessionIds - complete account members in the selected order, including hidden archives.
		* @param rowState - registry-global pin and archive sets plus the archived filter.
		* @param statuses - unified UI status by Session.
		* @returns flat rows in sectioned order with current status indicators.
		*/
		function deriveFlat(list, sessionIds, rowState, statuses) {
			const archived = new Set(rowState.archivedSessionIds);
			const pinned = new Set(rowState.pinnedSessionIds);
			const current = mainSessionId(list);
			return sectionMembers(sessionIds.flatMap((id) => {
				const session = list.byId[id];
				return session !== void 0 && sessionVisible(session, current, archived, rowState.archivedFilter) ? [session] : [];
			}), pinned, archived).map((session) => sessionNode(session, list, statuses, pinned, archived));
		}
		/**
		* Merge immediate title/Workspace/Session id substring matches with ranked Host content
		* matches. Local rows lead newest-first, content-only rows retain backend
		* order, and duplicate sessions receive the backend snippet in place.
		* @param list - session metadata authority.
		* @param workspaces - Workspace membership and display labels.
		* @param query - caller text; surrounding whitespace is ignored.
		* @param archivedSessionIds - registry-global archive set (members match per the archived filter).
		* @param archivedFilter - archived-row visibility choice; search follows it.
		* @param statuses - unified UI status by Session.
		* @param content - ranked Host content-search page.
		* @param limit - protocol-owned maximum merged row count.
		* @returns bounded deduplicated flat rows and a refine-query hint bit.
		*/
		function deriveSearchResults(list, workspaces, query, archivedSessionIds, archivedFilter, statuses, content, limit) {
			const q = query.trim().toLowerCase();
			if (q === "") return {
				items: [],
				hasMore: false
			};
			const archived = new Set(archivedSessionIds);
			const current = mainSessionId(list);
			const workspaceBySession = /* @__PURE__ */ new Map();
			for (const workspace of workspaces) for (const sessionId of workspace.sessionIds) if (!workspaceBySession.has(sessionId)) workspaceBySession.set(sessionId, workspace.title);
			const labelOf = (summary) => workspaceBySession.get(summary.id) ?? workspaceLabel(summary.cwd);
			const contentBySession = /* @__PURE__ */ new Map();
			for (const item of content.items) if (!contentBySession.has(item.sessionId)) contentBySession.set(item.sessionId, item);
			const local = [];
			for (const id of list.ids) {
				const summary = list.byId[id];
				if (summary === void 0 || summary.blank || !sessionVisible(summary, current, archived, archivedFilter)) continue;
				if (sessionTitle(summary).toLowerCase().includes(q) || labelOf(summary).toLowerCase().includes(q) || summary.id.toLowerCase().includes(q)) local.push(summary);
			}
			const localById = new Map(local.map((summary) => [summary.id, summary]));
			const orderedLocal = orderByRecency(local.map((summary) => summary.id), list.byId).map((id) => localById.get(id));
			const ordered = [];
			const included = /* @__PURE__ */ new Set();
			const include = (summary) => {
				if (included.has(summary.id)) return;
				included.add(summary.id);
				ordered.push(summary);
			};
			for (const summary of orderedLocal) include(summary);
			for (const item of content.items) {
				const summary = list.byId[item.sessionId];
				if (summary !== void 0 && !summary.blank && sessionVisible(summary, current, archived, archivedFilter)) include(summary);
			}
			return {
				items: ordered.slice(0, limit).map((summary) => {
					const match = contentBySession.get(summary.id);
					const status = statuses.get(summary.id);
					const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind);
					return {
						id: summary.id,
						title: sessionTitle(summary),
						workspace: labelOf(summary),
						running: status?.running ?? summary.running,
						runningSubagentCount: runningChildCount(list, summary.id, statuses),
						...pendingInteraction === void 0 ? {} : { pendingInteraction },
						completed: status?.completionUnread === true,
						archived: archived.has(summary.id),
						...match === void 0 ? {} : { snippet: match.snippet }
					};
				}),
				hasMore: content.hasMore || ordered.length > limit
			};
		}
		/** Normalize separators for comparison without interpreting POSIX backslashes as separators. */
		function folderPath(path) {
			return (/^[A-Za-z]:[/\\]/.test(path) || path.startsWith("\\\\") ? path.replaceAll("\\", "/") : path).replace(/\/+$/, "");
		}
		/**
		* Find the nearest registered ancestor, excluding the Workspace directory itself.
		* Paths use Host spelling; matching is case-sensitive, like Workspace identity.
		* @param path - Workspace directory.
		* @param parents - registered Workspace directory paths.
		* @returns the owning parent path, or undefined when no parent contains the Workspace.
		*/
		function owningParentFolder(path, parents) {
			const child = folderPath(path);
			let owner;
			let length = -1;
			for (const parent of parents) {
				const root = folderPath(parent);
				if (root.length > length && child !== root && child.startsWith(`${root}/`)) {
					owner = parent;
					length = root.length;
				}
			}
			return owner;
		}
		//#endregion
		//#region lib/types/client/stores.js
		/**
		* The workspace browser's viewing store: the session-list grouping mode,
		* persisted across reloads. Module level exports the factory only (a
		* module-level handle would pin the store identity across plugin reloads);
		* register() receives the factory and the browser derives its PropsStore
		* share from the return type.
		*/
		/** Browser-local order account for the hierarchy-free flat Session list. */
		const FLAT_SESSION_ORDER_KEY = "__flat_session_order__";
		/** Copy read-only projections into the persisted mutable store representation. */
		function copySessionOrders(orders) {
			return Object.fromEntries(Object.entries(orders).map(([key, order]) => [key, [...order]]));
		}
		/**
		* Create the workspace browser viewing store handle.
		* @returns the store handle (spec + type + identity + factory in one).
		*/
		function createWorkspaceViewStore() {
			return (0, _deepseek_ai_dsh_client_store.defineStore)({
				init: () => ({
					groupBy: "workspace",
					orderBy: "updated",
					groupExpansion: {},
					sessionOrderByAccount: {},
					archivedFilter: "default"
				}),
				persist: "dsh.workspace.view.v5",
				actions: {
					setGroupBy: (d, mode) => {
						d.groupBy = mode;
					},
					setOrderBy: (d, mode, initialOrders) => {
						if (mode === d.orderBy) return;
						d.sessionOrderByAccount = mode === "manual" ? copySessionOrders(initialOrders) : {};
						d.orderBy = mode;
					},
					setGroupExpanded: (d, key, expanded) => {
						d.groupExpansion[key] = expanded;
					},
					retainAccountKeys: (d, workspaceKeys) => {
						const retained = new Set(workspaceKeys);
						d.groupExpansion = Object.fromEntries(Object.entries(d.groupExpansion).filter(([key]) => retained.has(key)));
						d.sessionOrderByAccount = Object.fromEntries(Object.entries(d.sessionOrderByAccount).filter(([key]) => retained.has(key)));
						delete d.sessionUpdatedAtByAccount;
					},
					syncSessionOrders: (d, orders) => {
						if (d.orderBy !== "manual") return;
						Object.assign(d.sessionOrderByAccount, copySessionOrders(orders));
					},
					setSessionOrder: (d, accountKey, order, initialOrders) => {
						if (d.orderBy === "updated") d.sessionOrderByAccount = copySessionOrders(initialOrders);
						else Object.assign(d.sessionOrderByAccount, copySessionOrders(initialOrders));
						d.orderBy = "manual";
						d.sessionOrderByAccount[accountKey] = [...order];
					},
					pinSessionOrder: (d, sessionId, accountKeys, source) => {
						const selected = new Set(accountKeys);
						d.sessionOrderByAccount = Object.fromEntries(Object.entries(source.members).map(([key, members]) => {
							const order = reconcileManualOrder(members, d.sessionOrderByAccount[key], source.summaries, source.rowState);
							return [key, selected.has(key) ? [sessionId, ...order.filter((id) => id !== sessionId)] : order];
						}));
					},
					setArchivedFilter: (d, filter) => {
						d.archivedFilter = filter;
					}
				}
			});
		}
		//#endregion
		//#region lib/types/client/pin-order.js
		/**
		* Every account's complete membership: each Workspace, Ungrouped, and the flat list.
		* @param workspaces - current Host Workspaces.
		* @param list - current Session list snapshot.
		* @param rowState - registry-global pin and archive sets.
		* @returns the order source for one pin write.
		*/
		function pinOrderSource(workspaces, list, rowState) {
			const accounted = new Set(workspaces.flatMap((workspace) => workspace.sessionIds));
			return {
				members: Object.fromEntries([
					...workspaces.map((workspace) => [workspace.workspaceId, workspace.sessionIds]),
					["", list.ids.filter((id) => list.byId[id] !== void 0 && !accounted.has(id))],
					[FLAT_SESSION_ORDER_KEY, sessionMemberIds(list)]
				]),
				summaries: list.byId,
				rowState
			};
		}
		/**
		* The accounts a pinned Session leads: its group (or Ungrouped) and the flat list.
		* @param workspaces - current Host Workspaces.
		* @param sessionId - the Session being pinned.
		* @returns the account keys `pinSessionOrder` fronts.
		*/
		function pinOrderAccounts(workspaces, sessionId) {
			return [owningGroupKey(workspaces, sessionId), FLAT_SESSION_ORDER_KEY];
		}
		//#endregion
		//#region lib/types/client/navigation.js
		/** Workspace archive and directory UI capability. */
		/** Structured directory failure exposed to directory UI consumers. */
		var DirectoryBrowseError = class extends Error {
			rpcError;
			name = "DirectoryBrowseError";
			/** @param rpcError - Host directory business failure. */
			constructor(rpcError) {
				super(`directory browse failed: ${rpcError.code}: ${rpcError.message}`);
				this.rpcError = rpcError;
			}
		};
		/** Implements Workspace archive and directory UI operations. */
		var UiWorkspaceService = class extends _deepseek_ai_cordis.Service {
			directoryPicker;
			workspaces;
			sessions;
			view;
			notify;
			/** The latest in-flight connection per Workspace; a request joins it only when both name the same preset. */
			connecting = /* @__PURE__ */ new Map();
			lifetime = new AbortController();
			selection = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({}, { persist: { name: "dsh.sessions.current" } });
			mainReference;
			restorationNavigation;
			/**
			* @param ctx - Client root Context.
			* @param directoryPicker - the directory-picking Remote namespace.
			* @param workspaces - pure Workspace Controller.
			* @param sessions - pure Session Controller.
			* @param view - the browser's viewing-store write set (one instance shared with its registration).
			* @param notify - show one notice through the Workspace notice channel.
			*/
			constructor(ctx, directoryPicker, workspaces, sessions, view, notify) {
				super(ctx, "uiWorkspace");
				this.directoryPicker = directoryPicker;
				this.workspaces = workspaces;
				this.sessions = sessions;
				this.view = view;
				this.notify = notify;
				ctx.effect(() => {
					const stop = this.watchNavigation();
					return () => {
						stop();
						this.lifetime.abort();
						const reference = this.mainReference;
						this.mainReference = void 0;
						reference?.release();
					};
				}, "ui-workspace: Workspace navigation policy");
			}
			connectWorkspace(workspaceId, options = {}) {
				return this.connectBlank(workspaceId, options);
			}
			/**
			* @param reuse - preset for the reused or created blank.
			*/
			async connectBlank(workspaceId, reuse) {
				const workspace = this.workspaces.list.getSnapshot().items.find((item) => item.workspaceId === workspaceId);
				if (workspace === void 0) throw new Error(`uiWorkspace.connectWorkspace: unknown workspace ${workspaceId}`);
				const inflight = this.connecting.get(workspaceId);
				if (inflight !== void 0 && inflight.agentPreset === reuse.agentPreset) return inflight.attempt;
				const attempt = this.createInWorkspace(workspace, reuse).finally(() => {
					if (this.connecting.get(workspaceId)?.attempt === attempt) this.connecting.delete(workspaceId);
				});
				this.connecting.set(workspaceId, {
					agentPreset: reuse.agentPreset,
					attempt
				});
				return attempt;
			}
			/** Name the first reusable member blank; a requested preset also skips blanks listing another preset. */
			createInWorkspace(workspace, options) {
				const archived = this.workspaces.list.getSnapshot().archivedSessionIds;
				const sessions = this.sessions.list.getSnapshot();
				const blank = sessions.ids.find((id) => {
					const summary = sessions.byId[id];
					const listed = summary?.projectionValues?.agentPreset;
					return summary !== void 0 && summary.blank && summary.cwd === workspace.path && workspace.sessionIds.includes(id) && !archived.includes(id) && (options.agentPreset === void 0 || typeof listed !== "string" || listed === options.agentPreset);
				});
				return this.createNamed({
					workspaceId: workspace.workspaceId,
					...blank === void 0 ? {} : { sessionId: blank },
					...options.agentPreset === void 0 ? {} : { agentPreset: options.agentPreset }
				});
			}
			/**
			* Create through the Host. A named blank the Host declined may still read as
			* blank from stale cached list metadata, which hides it from the Session tree;
			* its projections are reloaded so the row reflects its log.
			*/
			async createNamed(request) {
				const sessionId = await this.sessions.create(request);
				const named = request.sessionId;
				if (named !== void 0 && named !== sessionId) this.sessions.refreshProjections(named).catch((reason) => {
					console.warn("declined blank Session projection reload failed:", reason);
				});
				return sessionId;
			}
			/**
			* Reopen a saved blank Session under the preset its log recorded, or under
			* the Host default once that preset no longer activates. Listed values are
			* cached hints that can lag the log after an unclean Host exit, so the
			* Session's projections are reloaded before the preset is read; a Session
			* that still awaits a format migration reloads only those cached hints.
			*/
			async restoreBlank(workspaceId, sessionId) {
				await this.sessions.refreshProjections(sessionId);
				const recorded = this.sessions.list.getSnapshot().byId[sessionId]?.projectionValues?.agentPreset;
				const request = {
					workspaceId,
					sessionId
				};
				if (typeof recorded !== "string") return this.createNamed(request);
				try {
					return await this.createNamed({
						...request,
						agentPreset: recorded
					});
				} catch (error) {
					const code = sessionCreateErrorOf(error)?.rpcError.code;
					if (code !== "agent-preset/not-found" && code !== "agent-preset/invalid") throw error;
					return this.createNamed(request);
				}
			}
			openSession(target) {
				this.replaceMain(target, this.lifetime.signal, "reveal");
			}
			openWorkspace(workspaceId, beforeOpen, options = {}) {
				return this.openWorkspaceSession(workspaceId, beforeOpen, options);
			}
			async openWorkspaceSession(workspaceId, beforeOpen, reuse) {
				const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal]);
				let sessionId;
				try {
					sessionId = await this.connectBlank(workspaceId, reuse);
				} catch (error) {
					if (!navigation.aborted) this.notify({
						kind: "createFailed",
						message: creationFailureMessage(error)
					});
					throw error;
				}
				if (navigation.aborted) return;
				this.replaceMain(sessionId, navigation, "reveal", beforeOpen);
			}
			async forkSession(sessionId, onCreated, options) {
				return this.sessions.fork({
					sessionId,
					increaseTitle: true,
					...onCreated === void 0 ? {} : { onCreated },
					...options?.allowMigration === void 0 ? {} : { allowMigration: options.allowMigration }
				});
			}
			startSession(workspaceId, options) {
				const { agentPreset, ...draft } = options ?? {};
				const draftOptions = options === void 0 ? void 0 : draft;
				const initializeDraft = draftOptions !== void 0 && (draftOptions.prompt !== void 0 || (draftOptions.whenDraftExists ?? (draftOptions.clearPreviousDraft === true ? "replace" : "keep")) === "replace");
				const workspace = this.workspaces.list.getSnapshot();
				const sessions = this.sessions.list.getSnapshot();
				const current = this.mainReference?.sessionId;
				const currentWorkspaceId = current === void 0 ? void 0 : workspace.items.find((item) => item.sessionIds.includes(current))?.workspaceId;
				const recent = workspace.phase === "ready" && sessions.phase === "ready" ? recentWorkspace(workspace.items, sessions.byId) : void 0;
				const target = workspaceId ?? currentWorkspaceId ?? recent;
				if (target === void 0) {
					if (initializeDraft) {
						this.notify({
							kind: "createFailed",
							message: this.ctx.locale.bind("workspace")("draft.workspaceRequired")
						});
						return;
					}
					this.clearMain();
					return;
				}
				this.openWorkspace(target, initializeDraft ? (id) => {
					const binding = this.sessions.binding(id);
					if (binding === void 0) this.draftPreparationFailed();
					this.prepareDraft(binding, draftOptions);
				} : void 0, agentPreset === void 0 ? {} : { agentPreset }).catch((reason) => {
					console.warn("new session failed:", reason);
				});
			}
			prepareDraft(binding, options) {
				const conversation = this.ctx.get("conversation");
				if (conversation === void 0) this.draftPreparationFailed();
				if (conversation.input.requestDraftInitialization(binding, options) === "blocked") this.draftPreparationFailed();
			}
			draftPreparationFailed() {
				const message = this.ctx.locale.bind("workspace")("draft.initializationFailed");
				this.notify({
					kind: "createFailed",
					message
				});
				throw new Error(message);
			}
			async archiveSession(sessionId, options = {}) {
				await this.workspaces.archiveSession(sessionId, options);
				if (this.mainReference?.sessionId === sessionId) this.clearMain();
			}
			async unarchiveSession(sessionId) {
				await this.workspaces.unarchiveSession(sessionId);
			}
			async pinSession(sessionId) {
				await this.workspaces.pinSession(sessionId);
				const { items, pinnedSessionIds, archivedSessionIds } = this.workspaces.list.getSnapshot();
				this.view.pinSessionOrder(sessionId, pinOrderAccounts(items, sessionId), pinOrderSource(items, this.sessions.list.getSnapshot(), {
					pinnedSessionIds,
					archivedSessionIds
				}));
			}
			async unpinSession(sessionId) {
				await this.workspaces.unpinSession(sessionId);
			}
			async pickDirectory() {
				const result = await this.directoryPicker.pick();
				if (!result.ok) throw new Error(`directory picker failed: ${result.error.message}`);
				return result.value;
			}
			async listDirectory(path, signal) {
				const result = await this.directoryPicker.list(path, signal);
				if (!result.ok) throw new DirectoryBrowseError(result.error);
				return result.value;
			}
			async createDirectory(path, name) {
				const result = await this.directoryPicker.createDirectory(path, name);
				if (!result.ok) throw new DirectoryBrowseError(result.error);
				return result.value;
			}
			whenAccess(workspaceId, action, callback) {
				const access = this.ctx.get("remoteAccess");
				/* v8 ignore next -- this plugin injects remoteAccess, so the service is active while uiWorkspace is reachable. */
				if (access === void 0) throw new Error("ui-workspace: whenAccess requires the remoteAccess service");
				return access.whenResourceAccess("workspace", workspaceId, action, callback);
			}
			watchNavigation() {
				let initial = "waiting";
				const reconcile = () => {
					if (this.lifetime.signal.aborted) return;
					if (this.clearArchivedCurrent()) return;
					if (initial !== "waiting" || this.restorationNavigation?.aborted === true) return;
					const workspace = this.workspaces.list.getSnapshot();
					const sessions = this.sessions.list.getSnapshot();
					if (workspace.phase !== "ready" || sessions.phase !== "ready") return;
					if (this.mainReference !== void 0) {
						initial = "done";
						return;
					}
					initial = "connecting";
					this.restoreSelection(workspace, sessions).then(() => {
						initial = "done";
					}, (reason) => {
						if (this.lifetime.signal.aborted) return;
						initial = "waiting";
						console.warn("initial Session restoration failed:", reason);
					});
				};
				const disposeWorkspaces = this.workspaces.list.subscribe(reconcile);
				const disposeSessions = this.sessions.list.subscribe(reconcile);
				reconcile();
				return () => {
					this.lifetime.abort();
					disposeSessions();
					disposeWorkspaces();
				};
			}
			async restoreSelection(workspaces, sessions) {
				const saved = this.selection.getSnapshot();
				if (saved.subagentAddress !== void 0) {
					this.replaceMain(saved.subagentAddress, this.lifetime.signal, "preserve");
					return;
				}
				const summary = saved.sessionId === void 0 ? void 0 : sessions.byId[saved.sessionId];
				const workspace = summary === void 0 ? void 0 : workspaces.items.find((item) => item.sessionIds.includes(summary.id));
				if (summary !== void 0 && (!summary.blank || workspace === void 0)) {
					this.replaceMain(summary.id, this.lifetime.signal, "preserve");
					return;
				}
				const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal]);
				this.restorationNavigation = navigation;
				let sessionId;
				if (summary !== void 0 && workspace !== void 0 && summary.cwd === workspace.path && !workspaces.archivedSessionIds.includes(summary.id)) sessionId = await this.restoreBlank(workspace.workspaceId, summary.id);
				let target = workspace?.workspaceId ?? recentWorkspace(workspaces.items, sessions.byId);
				if (target === void 0 && workspaces.items.length === 0 && sessions.ids.length === 0) {
					const prepared = await this.initializeDefaultWorkspace(navigation);
					if (navigation.aborted) return;
					target = prepared?.workspaceId;
				}
				if (sessionId === void 0 && target !== void 0) sessionId = await this.connectWorkspace(target);
				if (sessionId !== void 0 && !navigation.aborted) this.replaceMain(sessionId, navigation, "preserve");
			}
			async initializeDefaultWorkspace(signal) {
				try {
					return await this.workspaces.initializeDefault(signal);
				} catch (_error) {
					if (!signal.aborted) this.notify({ kind: "defaultWorkspaceFailed" });
					return;
				}
			}
			/** @returns true when an archived current selection was cleared. */
			clearArchivedCurrent() {
				const current = this.mainReference?.sessionId;
				if (current === void 0 || !this.workspaces.list.getSnapshot().archivedSessionIds.includes(current)) return false;
				this.clearMain();
				return true;
			}
			clearMain() {
				const previous = this.mainReference;
				this.mainReference = void 0;
				this.selection.set({});
				previous?.release();
				this.ctx.layout.selectPanel(null);
			}
			replaceMain(target, signal, panel, beforeOpen) {
				signal.throwIfAborted();
				const reference = this.sessions.retain(target, { source: "mainView" });
				try {
					signal.throwIfAborted();
					beforeOpen?.(reference.sessionId);
					if (signal.aborted) {
						reference.release();
						return;
					}
					const subagentAddress = typeof target === "string" ? this.sessions.subagentAddress(reference.sessionId) : target;
					this.selection.set({
						sessionId: reference.sessionId,
						...subagentAddress === void 0 ? {} : { subagentAddress }
					});
				} catch (error) {
					reference.release();
					throw error;
				}
				const previous = this.mainReference;
				this.mainReference = reference;
				previous?.release();
				if (panel === "reveal") this.ctx.layout.selectPanel(null);
			}
		};
		/**
		* `error` as the Session Controller's creation failure, or undefined when it
		* is not one. Client plugin bundles do not share error-class identity, so the
		* name decides.
		*/
		function sessionCreateErrorOf(error) {
			return error instanceof Error && error.name === "SessionCreateError" ? error : void 0;
		}
		/**
		* The words a failed Session creation is reported in: a Host refusal keeps its
		* stable code and message; any other failure keeps its own message.
		*/
		function creationFailureMessage(error) {
			const refused = sessionCreateErrorOf(error);
			if (refused !== void 0) return `${refused.rpcError.code}: ${refused.rpcError.message}`;
			return error instanceof Error ? error.message : String(error);
		}
		/** Stable tie-breaking follows Host Workspace order. */
		function recentWorkspace(workspaces, sessions) {
			let selected;
			let selectedTime = Number.NEGATIVE_INFINITY;
			for (const workspace of workspaces) {
				let latest = Number.NEGATIVE_INFINITY;
				for (const sessionId of workspace.sessionIds) {
					const session = sessions[sessionId];
					if (session !== void 0) latest = Math.max(latest, session.updatedAt);
				}
				if (latest === Number.NEGATIVE_INFINITY) latest = Date.parse(workspace.createdAt);
				if (selected === void 0 || latest > selectedTime) {
					selected = workspace.workspaceId;
					selectedTime = latest;
				}
			}
			return selected;
		}
		//#endregion
		//#region ../../../node_modules/.pnpm/clsx@2.1.1/node_modules/clsx/dist/clsx.mjs
		function r(e) {
			var t, f, n = "";
			if ("string" == typeof e || "number" == typeof e) n += e;
			else if ("object" == typeof e) if (Array.isArray(e)) {
				var o = e.length;
				for (t = 0; t < o; t++) e[t] && (f = r(e[t])) && (n && (n += " "), n += f);
			} else for (f in e) e[f] && (n && (n += " "), n += f);
			return n;
		}
		function clsx() {
			for (var e, t, f = 0, n = "", o = arguments.length; f < o; f++) (e = arguments[f]) && (t = r(e)) && (n && (n += " "), n += t);
			return n;
		}
		//#endregion
		//#region rows/WorkspaceBrowser.module.css
		const css$2 = ".dshSgWorkspace_root{--dsh-session-list-edge-inset:var(--dsh-sidebar-inline-padding);--dsh-session-list-scrollbar-width:5px;--dsh-session-list-scrollbar-offset:2px;box-sizing:border-box;min-height:0;padding-right:var(--dsh-session-list-edge-inset);flex-direction:column;flex:1;display:flex}.dshSgWorkspace_root.dshSgWorkspace_rail{padding-right:0}.dshSgWorkspace_iconButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:28px;height:28px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}.dshSgWorkspace_iconButton:focus-visible,.dshSgWorkspace_searchButton:focus-visible,.dshSgWorkspace_clearButton:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}@media (hover:hover){.dshSgWorkspace_iconButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.dshSgWorkspace_viewOptionsMenu{min-width:200px}.dshSgWorkspace_sectionHeader{height:36px;padding-left:var(--dsh-sidebar-row-padding);box-sizing:border-box;border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-tertiary);flex:none;justify-content:flex-end;align-items:center;gap:4px;margin-bottom:4px;display:flex;overflow:hidden}.dshSgWorkspace_root:not(.dshSgWorkspace_rail) .dshSgWorkspace_sectionHeader{margin-top:2px;margin-right:-4px}.dshSgWorkspace_root:not(.dshSgWorkspace_rail) .dshSgWorkspace_sectionHeader.dshSgWorkspace_searchSpacingMotion{transition:margin-right .18s var(--ds-ease-in-out), padding-inline .18s var(--ds-ease-in-out), gap .18s var(--ds-ease-in-out)}.dshSgWorkspace_root:not(.dshSgWorkspace_rail) .dshSgWorkspace_sectionHeader:not(:has(.dshSgWorkspace_searchExpanded)){padding-right:1px}.dshSgWorkspace_sectionLabel{white-space:nowrap;opacity:1;visibility:visible;min-width:0;max-width:45%;transition:max-width .18s var(--ds-ease-in-out), margin-right .18s var(--ds-ease-in-out), opacity .12s var(--ds-ease-in-out), transform .18s var(--ds-ease-in-out), visibility 0s linear;flex:none;line-height:20px;position:relative;left:-1px;overflow:hidden}.dshSgWorkspace_sectionLabelHidden{opacity:0;visibility:hidden;max-width:0;margin-right:-4px;transition-delay:0s,0s,0s,0s,.18s;transform:translate(-4px)}.dshSgWorkspace_searchSlot{box-sizing:border-box;min-width:0;max-width:28px;transition:max-width .18s var(--ds-ease-in-out), padding-left .18s var(--ds-ease-in-out);flex:1;align-items:center;margin-left:auto;padding-left:0;display:flex}.dshSgWorkspace_searchSlotExpanded{max-width:100%;padding-left:0}.dshSgWorkspace_headerActions{opacity:1;visibility:visible;max-width:60px;transition:max-width .18s var(--ds-ease-in-out), opacity .12s var(--ds-ease-in-out), transform .18s var(--ds-ease-in-out), visibility 0s linear;flex:none;align-items:center;gap:4px;display:flex;overflow:hidden}.dshSgWorkspace_headerActionsHidden{opacity:0;visibility:hidden;pointer-events:none;max-width:0;transition-delay:0s,0s,0s,.18s;transform:translate(4px)}.dshSgWorkspace_search{box-sizing:border-box;border-radius:var(--dsw-radius-sm);cursor:text;width:100%;height:28px;color:var(--dsw-alias-label-secondary);transition:width .18s var(--ds-ease-in-out), padding .18s var(--ds-ease-in-out), border-color .18s var(--ds-ease-in-out), background-color .18s var(--ds-ease-in-out);background:0 0;border:none;flex:none;align-items:center;gap:0;margin:0;padding:0;display:flex;overflow:hidden}.dshSgWorkspace_root:not(.dshSgWorkspace_rail) .dshSgWorkspace_sectionHeader:has(.dshSgWorkspace_searchExpanded){padding-inline:calc(var(--dsh-sidebar-paint-inset) + 1px);gap:0;margin-right:0}.dshSgWorkspace_sectionHeader:has(.dshSgWorkspace_searchExpanded) .dshSgWorkspace_sectionLabelHidden{margin-right:0}.dshSgWorkspace_searchExpanded{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);width:100%;height:32px;color:var(--dsw-alias-label-caption);background:0 0;margin-inline:0;padding:0 4px 0 0}.dshSgWorkspace_searchButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:28px;height:28px;color:inherit;background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}.dshSgWorkspace_searchExpanded .dshSgWorkspace_searchButton{width:28px;height:32px}@media (hover:hover){.dshSgWorkspace_searchButton:hover{background:var(--dsw-alias-interactive-bg-hover)}.dshSgWorkspace_searchExpanded .dshSgWorkspace_searchButton:hover{background:0 0}}.dshSgWorkspace_searchInput{opacity:0;pointer-events:none;width:0;min-width:0;color:var(--dsw-alias-label-primary);transition:opacity .12s var(--ds-ease-in-out);background:0 0;border:none;outline:none;flex:1;font-size:13px;line-height:18px}.dshSgWorkspace_searchExpanded .dshSgWorkspace_searchInput{opacity:1;pointer-events:auto;margin-left:-2px}.dshSgWorkspace_searchInput::placeholder{color:var(--dsw-alias-label-tertiary)}.dshSgWorkspace_clearButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}@media (hover:hover){.dshSgWorkspace_clearButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.dshSgWorkspace_rail .dshSgWorkspace_sectionHeader{justify-content:flex-start;gap:0;margin-bottom:12px;padding-left:0}.dshSgWorkspace_rail .dshSgWorkspace_headerActions{max-width:none}.dshSgWorkspace_rail .dshSgWorkspace_iconButton{border-radius:var(--dsw-radius-md);width:36px;height:36px;color:var(--dsw-alias-label-primary)}.dshSgWorkspace_rail .dshSgWorkspace_search{border-radius:var(--dsw-radius-md);background:0 0;border-color:#0000;gap:0;width:36px;height:36px;margin:0 0 12px;padding:0}.dshSgWorkspace_rail .dshSgWorkspace_searchButton{border-radius:var(--dsw-radius-md);width:36px;height:36px;color:var(--dsw-alias-label-primary)}@media (hover:hover){.dshSgWorkspace_rail .dshSgWorkspace_searchButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.dshSgWorkspace_listArea{min-height:0;margin-left:-4px;margin-right:calc(-1 * var(--dsh-session-list-edge-inset));flex-direction:column;flex:1;padding-left:4px;display:flex;overflow:visible}.dshSgWorkspace_rail .dshSgWorkspace_listArea{margin-left:0;margin-right:0;padding-left:0}.dshSgWorkspace_treeBody{flex-direction:column;flex:1;min-height:0;display:flex;position:relative}.dshSgWorkspace_fade{left:0;right:var(--dsh-session-list-edge-inset);background:linear-gradient(to bottom, transparent, var(--dsw-specific-sidebar-fill));pointer-events:none;height:24px;position:absolute;bottom:0}[data-platform=darwin] .dshSgWorkspace_fade{display:none}.dshSgWorkspace_wide{animation:dshSgWorkspace_wide-in .2s var(--ds-ease-in-out)}@keyframes dshSgWorkspace_wide-in{0%{opacity:0}}.dshSgWorkspace_list{min-height:0;margin-left:-4px;margin-right:var(--dsh-session-list-scrollbar-offset);padding-left:4px;padding-right:calc(var(--dsh-session-list-edge-inset) - var(--dsh-session-list-scrollbar-width) - var(--dsh-session-list-scrollbar-offset));scrollbar-gutter:stable;flex:1;padding-bottom:16px;overflow-y:auto}.dshSgWorkspace_flatList>*+*,.dshSgWorkspace_searchTree>[role=treeitem]+[role=treeitem],.dshSgWorkspace_groupSection>*+*{margin-top:2px}.dshSgWorkspace_searchStatus{color:var(--dsw-alias-label-tertiary);padding:10px 12px;font-size:12px;line-height:18px}.dshSgWorkspace_skeletonRow{align-items:flex-start;gap:var(--dsh-sidebar-label-gap);box-sizing:border-box;min-height:48px;padding:6px var(--dsh-sidebar-row-padding) 7px;display:flex}.dshSgWorkspace_skeletonDot{corner-shape:round;border-radius:50%;flex:none;width:16px;height:16px}.dshSgWorkspace_skeletonBars{flex-direction:column;flex:1;gap:6px;min-width:0;display:flex}.dshSgWorkspace_skeletonDot,.dshSgWorkspace_skeletonBar{background:var(--dsw-alias-bg-skeleton);animation:2s cubic-bezier(.36,0,.64,1) infinite dshSgWorkspace_search-skeleton}.dshSgWorkspace_skeletonBar{border-radius:var(--dsw-radius-xs);width:65%;height:16px}.dshSgWorkspace_skeletonBarWide{width:90%;height:13px}@keyframes dshSgWorkspace_search-skeleton{0%{opacity:1}40%{opacity:.6}80%,to{opacity:1}}.dshSgWorkspace_groupSection{position:relative}.dshSgWorkspace_groupSection+.dshSgWorkspace_groupSection{margin-top:4px}.dshSgWorkspace_listTopDropIndicator,.dshSgWorkspace_workspaceDropBefore:before,.dshSgWorkspace_workspaceDropAfter:after{content:\"\";z-index:1;background:linear-gradient(55deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 0 / 5px 7px no-repeat, linear-gradient(125deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 5px / 5px 7px no-repeat, linear-gradient(var(--dsw-alias-state-business-primary) 0 0) 4px 5px / calc(100% - 4px) 2px no-repeat;pointer-events:none;height:12px;position:absolute;left:0;right:0}.dshSgWorkspace_listTopDropIndicator{top:-8px;left:0;right:var(--dsh-session-list-edge-inset)}.dshSgWorkspace_listTopDropActive>.dshSgWorkspace_workspaceDropBefore:first-child:before{display:none}.dshSgWorkspace_workspaceDropBefore:before{top:-8px}.dshSgWorkspace_workspaceDropAfter:after{bottom:-8px}.dshSgWorkspace_sessionOverflowButton{border-radius:var(--dsw-radius-sm);width:100%;height:28px;padding:0 var(--dsh-sidebar-row-padding) 0 calc(var(--dsh-sidebar-row-padding) + 16px + var(--dsh-sidebar-label-gap) + var(--dsh-workspace-indent,0px));cursor:pointer;text-align:left;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;font-size:12px}.dshSgWorkspace_groupSection>.dshSgWorkspace_sessionOverflowButton{margin-top:0}@media (hover:hover){.dshSgWorkspace_sessionOverflowButton:hover{color:var(--dsw-alias-label-secondary);background:0 0}}.dshSgWorkspace_empty{color:var(--dsw-alias-label-tertiary);padding:16px 12px;font-size:13px}.dshSgWorkspace_emptyState{color:var(--dsw-alias-label-tertiary);flex-direction:column;align-items:center;gap:8px;margin-top:80px;padding:0 12px;font-size:13px;line-height:20px;display:flex}.dshSgWorkspace_emptyState>svg{color:var(--dsw-alias-label-caption);margin-bottom:4px}.dshSgWorkspace_emptyAction{cursor:pointer;color:var(--dsw-alias-link);background:0 0;border:none;padding:0;font-size:13px;line-height:20px}.dshSgWorkspace_renameInput{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);width:100%;height:44px;color:var(--dsw-alias-label-primary);background:0 0;outline:none;padding:7px 14px;font-size:14px;font-weight:400;line-height:22px}.dshSgWorkspace_renameInput:disabled{color:var(--dsw-alias-label-dimmed)}.dshSgWorkspace_renameError{color:var(--dsw-alias-state-error-primary);margin-top:8px;font-size:12px;line-height:18px}.dshSgWorkspace_deleteAction:not(:disabled){color:var(--dsw-alias-state-error-primary)}.dshSgWorkspace_deleteStatus{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}.dshSgWorkspace_archiveActivity{color:var(--dsw-alias-label-primary);margin:0 0 8px;padding-left:18px;font-size:13px;line-height:20px}.dshSgWorkspace_archiveActivity li{overflow-wrap:anywhere}@media (pointer:coarse){.dshSgWorkspace_searchInput,.dshSgWorkspace_renameInput{font-size:16px}}@media (prefers-reduced-motion:reduce){.dshSgWorkspace_wide,.dshSgWorkspace_skeletonDot,.dshSgWorkspace_skeletonBar{animation:none}.dshSgWorkspace_root:not(.dshSgWorkspace_rail) .dshSgWorkspace_sectionHeader.dshSgWorkspace_searchSpacingMotion,.dshSgWorkspace_search,.dshSgWorkspace_sectionLabel,.dshSgWorkspace_searchSlot,.dshSgWorkspace_searchInput,.dshSgWorkspace_headerActions{transition:none}}";
		const tagId$2 = "@koishi/dsh-smart-session-groups/WorkspaceBrowser.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$2) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@koishi/dsh-smart-session-groups";
			tag.dataset.pluginCss = tagId$2;
			tag.textContent = css$2;
			document.head.appendChild(tag);
		}
		var WorkspaceBrowser_module_css_default = {
			"archiveActivity": "dshSgWorkspace_archiveActivity",
			"clearButton": "dshSgWorkspace_clearButton",
			"deleteAction": "dshSgWorkspace_deleteAction",
			"deleteStatus": "dshSgWorkspace_deleteStatus",
			"empty": "dshSgWorkspace_empty",
			"emptyAction": "dshSgWorkspace_emptyAction",
			"emptyState": "dshSgWorkspace_emptyState",
			"fade": "dshSgWorkspace_fade",
			"flatList": "dshSgWorkspace_flatList",
			"groupSection": "dshSgWorkspace_groupSection",
			"headerActions": "dshSgWorkspace_headerActions",
			"headerActionsHidden": "dshSgWorkspace_headerActionsHidden",
			"iconButton": "dshSgWorkspace_iconButton",
			"list": "dshSgWorkspace_list",
			"listArea": "dshSgWorkspace_listArea",
			"listTopDropActive": "dshSgWorkspace_listTopDropActive",
			"listTopDropIndicator": "dshSgWorkspace_listTopDropIndicator",
			"rail": "dshSgWorkspace_rail",
			"renameError": "dshSgWorkspace_renameError",
			"renameInput": "dshSgWorkspace_renameInput",
			"root": "dshSgWorkspace_root",
			"search": "dshSgWorkspace_search",
			"search-skeleton": "dshSgWorkspace_search-skeleton",
			"searchButton": "dshSgWorkspace_searchButton",
			"searchExpanded": "dshSgWorkspace_searchExpanded",
			"searchInput": "dshSgWorkspace_searchInput",
			"searchSlot": "dshSgWorkspace_searchSlot",
			"searchSlotExpanded": "dshSgWorkspace_searchSlotExpanded",
			"searchSpacingMotion": "dshSgWorkspace_searchSpacingMotion",
			"searchStatus": "dshSgWorkspace_searchStatus",
			"searchTree": "dshSgWorkspace_searchTree",
			"sectionHeader": "dshSgWorkspace_sectionHeader",
			"sectionLabel": "dshSgWorkspace_sectionLabel",
			"sectionLabelHidden": "dshSgWorkspace_sectionLabelHidden",
			"sessionOverflowButton": "dshSgWorkspace_sessionOverflowButton",
			"skeletonBar": "dshSgWorkspace_skeletonBar",
			"skeletonBarWide": "dshSgWorkspace_skeletonBarWide",
			"skeletonBars": "dshSgWorkspace_skeletonBars",
			"skeletonDot": "dshSgWorkspace_skeletonDot",
			"skeletonRow": "dshSgWorkspace_skeletonRow",
			"treeBody": "dshSgWorkspace_treeBody",
			"viewOptionsMenu": "dshSgWorkspace_viewOptionsMenu",
			"wide": "dshSgWorkspace_wide",
			"wide-in": "dshSgWorkspace_wide-in",
			"workspaceDropAfter": "dshSgWorkspace_workspaceDropAfter",
			"workspaceDropBefore": "dshSgWorkspace_workspaceDropBefore"
		};
		//#endregion
		//#region lib/types/client/rows/WorkspaceDialogs.js
		/** Workspace rename and removal dialogs, keyed by their captured request. */
		/** @param props - captured request, current Workspace list, and existing mutations. @returns the active dialog. */
		function WorkspaceDialogs({ request, workspaces, renameWorkspace, deleteWorkspace, settleWorkspaceAction, t }) {
			const composingRef = (0, react.useRef)(false);
			const renameTarget = request.action === "rename" ? request : null;
			const [renameDraft, setRenameDraft] = (0, react.useState)(request.displayTitle);
			const [renaming, setRenaming] = (0, react.useState)(false);
			const [renameError, setRenameError] = (0, react.useState)(null);
			const renameTrimmed = renameDraft.trim();
			const renameDuplicate = renameTarget !== null && renameTrimmed !== "" && workspaces.some((w) => w.workspaceId !== renameTarget.workspaceId && w.title === renameTrimmed);
			const renameBlocked = renaming || renameTrimmed === "" || renameTarget === null || renameTrimmed === renameTarget.storedTitle || renameDuplicate;
			const closeRename = () => {
				if (renaming) return;
				settleWorkspaceAction();
				setRenameError(null);
			};
			const confirmRename = () => {
				if (renameBlocked) return;
				setRenaming(true);
				setRenameError(null);
				renameWorkspace(renameTarget.workspaceId, renameTrimmed).then(() => {
					setRenaming(false);
					settleWorkspaceAction();
				}).catch((reason) => {
					setRenaming(false);
					setRenameError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			const deleteTarget = request.action === "delete" ? request : null;
			const [deleting, setDeleting] = (0, react.useState)(false);
			const [deleteCommittedId, setDeleteCommittedId] = (0, react.useState)(null);
			const [deleteError, setDeleteError] = (0, react.useState)(null);
			(0, react.useEffect)(() => {
				if (deleteCommittedId === null || workspaces.some((workspace) => workspace.workspaceId === deleteCommittedId)) return;
				setDeleting(false);
				setDeleteCommittedId(null);
				settleWorkspaceAction();
			}, [
				deleteCommittedId,
				workspaces,
				settleWorkspaceAction
			]);
			const closeDelete = () => {
				if (deleting) return;
				settleWorkspaceAction();
				setDeleteError(null);
			};
			const confirmDelete = () => {
				/* v8 ignore next -- the Modal is absent without a target and its button is disabled while deleting. */
				if (deleting || deleteTarget === null) return;
				setDeleting(true);
				setDeleteCommittedId(null);
				setDeleteError(null);
				deleteWorkspace(deleteTarget.workspaceId).then(() => {
					setDeleteCommittedId(deleteTarget.workspaceId);
				}).catch((reason) => {
					setDeleting(false);
					setDeleteError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: renameTarget !== null,
				onClose: closeRename,
				closeLabel: t("close"),
				title: t("rename.workspace.title"),
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: renaming,
					onClick: closeRename,
					children: t("cancel")
				}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					disabled: renameBlocked,
					onClick: confirmRename,
					children: t("rename")
				})] }),
				children: [
					(0, react_jsx_runtime.jsx)("input", {
						className: WorkspaceBrowser_module_css_default.renameInput,
						value: renameDraft,
						"aria-label": t("field.workspaceName"),
						"data-modal-autofocus": true,
						disabled: renaming,
						onFocus: (e) => {
							e.target.select();
						},
						onChange: (e) => {
							setRenameDraft(e.target.value);
							setRenameError(null);
						},
						onCompositionStart: () => {
							composingRef.current = true;
						},
						onCompositionEnd: () => {
							composingRef.current = false;
						},
						onKeyDown: (e) => {
							if (e.key === "Enter" && !composingRef.current) {
								e.preventDefault();
								confirmRename();
							}
						}
					}),
					renameDuplicate && (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.renameError,
						role: "alert",
						children: t("conflict.named", { name: renameTrimmed })
					}),
					renameError !== null && (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.renameError,
						role: "alert",
						children: renameError
					})
				]
			}), (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: deleteTarget !== null,
				onClose: closeDelete,
				closeLabel: t("close"),
				title: t("delete.workspace"),
				...deleteTarget === null ? {} : { description: t("delete.desc", { name: deleteTarget.displayTitle }) },
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: deleting,
					onClick: closeDelete,
					children: t("cancel")
				}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					className: WorkspaceBrowser_module_css_default.deleteAction,
					disabled: deleting,
					onClick: confirmDelete,
					children: t("delete.workspace")
				})] }),
				children: [deleting && (0, react_jsx_runtime.jsx)("div", {
					className: WorkspaceBrowser_module_css_default.deleteStatus,
					role: "status",
					children: t("delete.pending")
				}), deleteError !== null && (0, react_jsx_runtime.jsx)("div", {
					className: WorkspaceBrowser_module_css_default.renameError,
					role: "alert",
					children: deleteError
				})]
			})] });
		}
		/**
		* The text one Workspace is labeled with. A Workspace still carrying the
		* automatic first-use title reads as the caller's localized default name; every
		* other title reads verbatim in every language. A title the user typed as
		* exactly {@link DEFAULT_WORKSPACE_DIRECTORY} is labeled as the default too;
		* nothing else depends on the distinction.
		* @param title - stored Workspace title.
		* @param localizedDefault - the default Workspace name in the active language.
		* @returns the title to display.
		*/
		function workspaceDisplayTitle(title, localizedDefault) {
			return title === "default-workspace" ? localizedDefault : title;
		}
		//#endregion
		//#region rows/Rows.module.css
		const css$1 = ".dshSgRows_projectRow,.dshSgRows_sessionRow{align-items:center;gap:var(--dsh-sidebar-label-gap);border-radius:var(--dsw-radius-md);border-inline:var(--dsh-sidebar-paint-inset) solid transparent;box-sizing:border-box;padding:0 8px;cursor:pointer;-webkit-user-select:none;user-select:none;color:var(--dsw-alias-label-primary);background-clip:padding-box;padding-inline-start:calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + var(--dsh-workspace-indent,0px));display:flex}@media (hover:hover){.dshSgRows_projectRow:hover{background-color:var(--dsw-alias-interactive-bg-hover)}}.dshSgRows_sessionRow.dshSgRows_selected{background-color:var(--dsw-alias-interactive-bg-hover)}.dshSgRows_dragPreview{background:var(--dsw-specific-sidebar-fill)}.dshSgRows_searchResultRow{box-sizing:border-box;border-radius:var(--dsw-radius-lg);width:100%;min-height:48px;padding:4px calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset));border:none;border-inline:var(--dsh-sidebar-paint-inset) solid transparent;cursor:pointer;text-align:left;color:var(--dsw-alias-label-primary);background:padding-box padding-box;flex-direction:column;align-items:stretch;display:flex}@media (hover:hover){.dshSgRows_searchResultRow:hover{background-color:var(--dsw-alias-interactive-bg-hover)}}.dshSgRows_searchResultRow.dshSgRows_selected{background-color:var(--dsw-alias-interactive-bg-hover)}.dshSgRows_searchResultHeading{align-items:center;min-width:0;display:flex}.dshSgRows_searchResultTitle{min-width:0;margin:0 var(--dsh-sidebar-label-gap);text-overflow:ellipsis;white-space:nowrap;flex:0 auto;font-size:14px;line-height:20px;overflow:hidden}.dshSgRows_searchResultMeta{min-width:0;margin-left:calc(16px + var(--dsh-sidebar-label-gap));align-items:center;gap:6px;display:flex}.dshSgRows_searchResultWorkspace,.dshSgRows_searchResultSnippet{text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:17px;overflow:hidden}.dshSgRows_searchResultWorkspace{max-width:40%;color:var(--dsw-alias-label-tertiary);flex:none}.dshSgRows_searchResultWorkspace:only-child{max-width:100%}.dshSgRows_searchResultSnippet{min-width:0;color:var(--dsw-alias-label-secondary);flex:1}.dshSgRows_projectRow{box-sizing:border-box;align-items:center;height:34px}.dshSgRows_projectRow .dshSgRows_rowActions{height:20px}.dshSgRows_sessionRow{gap:0;height:32px}.dshSgRows_sessionRow .dshSgRows_title{margin:0 6px 0 var(--dsh-sidebar-label-gap)}.dshSgRows_slot{width:16px;height:20px;color:var(--dsw-alias-label-tertiary);flex:none;justify-content:center;align-items:center;display:inline-flex}.dshSgRows_visuallyHidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}.dshSgRows_folderActive{color:var(--dsw-alias-state-business-primary)}.dshSgRows_projectRow .dshSgRows_chevron{display:none}@media (hover:hover){.dshSgRows_projectRow:hover .dshSgRows_chevron{display:inline-flex}.dshSgRows_projectRow:hover .dshSgRows_folder{display:none}}.dshSgRows_arrow{transition:transform .15s var(--ds-ease-in-out)}.dshSgRows_arrowOpen{transform:rotate(90deg)}.dshSgRows_projectText{flex-direction:column;flex:1;gap:2px;min-width:0;display:flex}.dshSgRows_title{text-overflow:ellipsis;white-space:nowrap;min-width:0;font-size:14px;line-height:20px;overflow:hidden}.dshSgRows_renameInput{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-button-elevated-fill);min-width:0;color:inherit;outline:none;padding:0 2px;font-size:14px;line-height:20px}.dshSgRows_sessionRow .dshSgRows_title{flex:1}.dshSgRows_sessionRow .dshSgRows_title[data-scrolled]{mask-image:linear-gradient(90deg,#0000,#000 12px)}.dshSgRows_sessionRow .dshSgRows_title[data-clipped]{mask-image:linear-gradient(270deg,#0000,#000 12px)}.dshSgRows_sessionRow .dshSgRows_title[data-scrolled][data-clipped]{mask-image:linear-gradient(90deg,#0000,#000 12px calc(100% - 12px),#0000)}.dshSgRows_meta{text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px;overflow:hidden}.dshSgRows_time{color:var(--dsw-alias-label-tertiary);flex:none;margin-inline-end:-1px;font-size:10px;line-height:16px}.dshSgRows_pinIndicator{width:16px;height:20px;color:var(--dsw-alias-label-caption);flex:none;justify-content:center;align-items:center;margin-left:6px;display:inline-flex}.dshSgRows_sessionRow.dshSgRows_archived .dshSgRows_title,.dshSgRows_searchResultRow.dshSgRows_archived .dshSgRows_searchResultTitle,.dshSgRows_searchResultRow.dshSgRows_archived .dshSgRows_searchResultWorkspace,.dshSgRows_searchResultRow.dshSgRows_archived .dshSgRows_searchResultSnippet{color:var(--dsw-alias-label-caption)}.dshSgRows_dot{flex:none}.dshSgRows_rowActions{flex:none;align-items:center;gap:13px;display:none}@media (hover:hover){.dshSgRows_projectRow:hover .dshSgRows_rowActions,.dshSgRows_searchResultRow:hover .dshSgRows_rowActions{display:inline-flex}}.dshSgRows_projectRow.dshSgRows_menuOpen .dshSgRows_rowActions{display:inline-flex}.dshSgRows_rowQuickActions{display:contents}.dshSgRows_searchResultHeading .dshSgRows_rowActions{margin-left:auto}.dshSgRows_rowResting{color:var(--dsw-alias-label-tertiary);flex:none;align-items:center;gap:6px;display:inline-flex}.dshSgRows_rowResting .dshSgRows_pinIndicator{margin-left:0}@media (hover:hover){.dshSgRows_sessionRow:hover{background-color:var(--dsw-alias-interactive-bg-hover)}.dshSgRows_sessionRow:hover .dshSgRows_rowActions,.dshSgRows_sessionRow.dshSgRows_menuOpen .dshSgRows_rowActions,html[data-input-modality=keyboard] .dshSgRows_sessionRow:focus-within .dshSgRows_rowActions{display:inline-flex}.dshSgRows_sessionRow:hover .dshSgRows_rowResting,.dshSgRows_sessionRow.dshSgRows_menuOpen .dshSgRows_rowResting,html[data-input-modality=keyboard] .dshSgRows_sessionRow:focus-within .dshSgRows_rowResting{display:none}.dshSgRows_sessionRow:hover .dshSgRows_title,.dshSgRows_sessionRow.dshSgRows_menuOpen .dshSgRows_title{text-overflow:clip}}@media (hover:none){.dshSgRows_projectRow .dshSgRows_rowActions,.dshSgRows_searchResultRow .dshSgRows_rowActions,.dshSgRows_sessionRow .dshSgRows_rowActions{display:inline-flex}.dshSgRows_sessionRow .dshSgRows_timestamp,.dshSgRows_sessionRow:has(.dshSgRows_pinnedAction) .dshSgRows_pinIndicator,.dshSgRows_sessionRow .dshSgRows_rowQuickActions>[data-slot]>:not(.dshSgRows_pinnedAction),.dshSgRows_projectRow[aria-expanded=false] .dshSgRows_rowActions{display:none}.dshSgRows_sessionRow .dshSgRows_pinnedAction{order:-1}}.dshSgRows_projectRow.dshSgRows_menuOpen,.dshSgRows_sessionRow.dshSgRows_menuOpen{background-color:var(--dsw-alias-interactive-bg-hover)}.dshSgRows_sessionRow.dshSgRows_dropBefore,.dshSgRows_sessionRow.dshSgRows_dropAfter{position:relative}.dshSgRows_sessionRow.dshSgRows_dropBefore:before,.dshSgRows_sessionRow.dshSgRows_dropAfter:after{content:\"\";z-index:1;left:calc(-1 * var(--dsh-sidebar-paint-inset));right:calc(4px - var(--dsh-sidebar-paint-inset));background:linear-gradient(55deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 0 / 5px 7px no-repeat, linear-gradient(125deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 5px / 5px 7px no-repeat, linear-gradient(var(--dsw-alias-state-business-primary) 0 0) 4px 5px / calc(100% - 4px) 2px no-repeat;pointer-events:none;height:12px;position:absolute}.dshSgRows_sessionRow.dshSgRows_dropBefore:before{top:-7px}.dshSgRows_sessionRow.dshSgRows_dropAfter:after{bottom:-7px}.dshSgRows_hoverContent{flex-direction:column;gap:8px;display:flex}.dshSgRows_hoverTitle{color:#fff;overflow-wrap:break-word;font-size:14px;line-height:20px}.dshSgRows_hoverPath{color:#cfd3d6;word-break:break-all;font-size:12px;line-height:16px}.dshSgRows_hoverTime{color:#cfd3d6;font-size:12px;line-height:16px}.dshSgRows_hoverStatus{color:#adb2b8;align-items:center;gap:8px;font-size:12px;line-height:20px;display:flex}.dshSgRows_hoverArchived svg{flex-shrink:0;margin:0 -4px}.dshSgRows_iconButton{border-radius:var(--dsw-radius-xs);cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;margin:-4px;padding:0;display:inline-flex}.dshSgRows_iconButton:focus-visible{outline-offset:-2px}@media (hover:hover){.dshSgRows_iconButton:hover{color:var(--dsw-alias-label-primary)}}.dshSgRows_chevron{color:var(--dsw-alias-label-caption)}@media (prefers-reduced-motion:reduce){.dshSgRows_arrow{transition:none;animation:none}}";
		const tagId$1 = "@koishi/dsh-smart-session-groups/Rows.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@koishi/dsh-smart-session-groups";
			tag.dataset.pluginCss = tagId$1;
			tag.textContent = css$1;
			document.head.appendChild(tag);
		}
		var Rows_module_css_default = {
			"archived": "dshSgRows_archived",
			"arrow": "dshSgRows_arrow",
			"arrowOpen": "dshSgRows_arrowOpen",
			"chevron": "dshSgRows_chevron",
			"dot": "dshSgRows_dot",
			"dragPreview": "dshSgRows_dragPreview",
			"dropAfter": "dshSgRows_dropAfter",
			"dropBefore": "dshSgRows_dropBefore",
			"folder": "dshSgRows_folder",
			"folderActive": "dshSgRows_folderActive",
			"hoverArchived": "dshSgRows_hoverArchived",
			"hoverContent": "dshSgRows_hoverContent",
			"hoverPath": "dshSgRows_hoverPath",
			"hoverStatus": "dshSgRows_hoverStatus",
			"hoverTime": "dshSgRows_hoverTime",
			"hoverTitle": "dshSgRows_hoverTitle",
			"iconButton": "dshSgRows_iconButton",
			"menuOpen": "dshSgRows_menuOpen",
			"meta": "dshSgRows_meta",
			"pinIndicator": "dshSgRows_pinIndicator",
			"pinnedAction": "dshSgRows_pinnedAction",
			"projectRow": "dshSgRows_projectRow",
			"projectText": "dshSgRows_projectText",
			"renameInput": "dshSgRows_renameInput",
			"rowActions": "dshSgRows_rowActions",
			"rowQuickActions": "dshSgRows_rowQuickActions",
			"rowResting": "dshSgRows_rowResting",
			"searchResultHeading": "dshSgRows_searchResultHeading",
			"searchResultMeta": "dshSgRows_searchResultMeta",
			"searchResultRow": "dshSgRows_searchResultRow",
			"searchResultSnippet": "dshSgRows_searchResultSnippet",
			"searchResultTitle": "dshSgRows_searchResultTitle",
			"searchResultWorkspace": "dshSgRows_searchResultWorkspace",
			"selected": "dshSgRows_selected",
			"sessionRow": "dshSgRows_sessionRow",
			"slot": "dshSgRows_slot",
			"time": "dshSgRows_time",
			"timestamp": "dshSgRows_timestamp",
			"title": "dshSgRows_title",
			"visuallyHidden": "dshSgRows_visuallyHidden"
		};
		//#endregion
		//#region lib/types/client/rows/Rows.js
		/**
		* Workspace browser tree row components (figma Cell set 14:3080): pure presentational —
		* all data and callbacks arrive via props. Hover swaps (folder->chevron,
		* time->ellipsis, action buttons) are CSS-only, and a session row's clipped
		* title marquees programmatically while the row is hovered. Workspace row
		* menus share captured Workspace actions with right-click. A Session row's "..." menu and
		* its hover buttons are the `sidebar.workspaces.session.menu.item` and
		* `sidebar.workspaces.session.row.action` lists, rendered through the
		* browser's `renderSlot` with the menu's open state as the occurrence's hook
		* context; this package's own actions are entries like any plugin's. The
		* session and workspace hover cards are suppressed while a menu is open.
		*/
		/** Sidebar-owned layout values needed by row copies mounted outside the sidebar. */
		const DRAG_PREVIEW_PROPERTIES = [
			"--dsh-sidebar-row-padding",
			"--dsh-sidebar-label-gap",
			"--dsh-sidebar-paint-inset"
		];
		/** Row display title: blank rows show the localized New Session label. */
		function displayTitle(node, t) {
			return node.blank ? t("session.new") : node.title || t("session.untitled");
		}
		const MIN_TITLE_REVEAL_PX = 8;
		const TITLE_MARQUEE_PX_PER_MS = .03;
		/**
		* Place the title's scroll position and publish the stylesheet's fade-mask
		* hooks: `data-scrolled` while the title has left its start (left fade) and
		* `data-clipped` while text remains beyond the right edge (right fade).
		* @param title - the row's clipping title element.
		* @param left - scroll offset in CSS pixels.
		* @param range - the title's maximum scroll offset in CSS pixels.
		*/
		function placeTitle(title, left, range) {
			if (typeof title.scrollTo === "function") title.scrollTo({
				left,
				behavior: "instant"
			});
			else title.scrollLeft = left;
			if (left > 0) title.dataset.scrolled = "";
			else delete title.dataset.scrolled;
			if (left < range) title.dataset.clipped = "";
			else delete title.dataset.clipped;
		}
		/**
		* Return the title to its resting state: scrolled to the start with both fade
		* masks off, so the resting ellipsis renders at full strength.
		* @param title - the row's clipping title element.
		*/
		function restTitle(title) {
			if (typeof title.scrollTo === "function") title.scrollTo({
				left: 0,
				behavior: "instant"
			});
			else title.scrollLeft = 0;
			delete title.dataset.scrolled;
			delete title.dataset.clipped;
		}
		/**
		* Marquee a title wider than its one-line cell while its row is hovered: the
		* title clips its own text, so entering crawls it at a constant speed until the
		* far edge (a fork's incremented title, for example) is in view, then rests
		* there under the pointer. Overflow of at most {@link MIN_TITLE_REVEAL_PX}
		* stays put — a barely-clipped title moving a few pixels reads as jitter, not a
		* reveal. Leaving returns the title to the start in one step, because the
		* resting ellipsis and the narrowed cell would otherwise meet the text while it
		* travelled back. Reduced motion jumps to the far edge instead of crawling.
		* @param title - ref to the row's clipping title element.
		* @returns stable pointer enter/leave handlers for the row.
		*/
		function useTitleMarquee(title) {
			const frame = (0, react.useRef)(0);
			const revealing = (0, react.useRef)(false);
			(0, react.useEffect)(() => () => {
				cancelAnimationFrame(frame.current);
			}, []);
			return (0, react.useMemo)(() => ({
				enter: (event) => {
					if (event?.pointerType === "touch") return;
					/* v8 ignore next -- defensive: the title span renders unconditionally. */
					if (title.current === null) return;
					if (revealing.current) return;
					revealing.current = true;
					const element = title.current;
					const range = element.scrollWidth - element.clientWidth;
					if (range <= MIN_TITLE_REVEAL_PX) return;
					if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
						placeTitle(element, range, range);
						return;
					}
					cancelAnimationFrame(frame.current);
					let previous;
					let position = 0;
					const step = (now) => {
						position += previous === void 0 ? 0 : (now - previous) * TITLE_MARQUEE_PX_PER_MS;
						previous = now;
						placeTitle(element, Math.min(position, range), range);
						if (position < range) frame.current = requestAnimationFrame(step);
					};
					frame.current = requestAnimationFrame(step);
				},
				leave: () => {
					revealing.current = false;
					cancelAnimationFrame(frame.current);
					/* v8 ignore next -- defensive: the title span renders unconditionally. */
					if (title.current === null) return;
					restTitle(title.current);
				}
			}), [title]);
		}
		/** Localized compact relative time ("刚刚"/"5分钟" in zh, "now"/"5min" in en). */
		function timeLabel(updatedAt, now, t) {
			const { unit, n } = (0, _deepseek_ai_dsh_client_ui_primitives.relativeTime)(updatedAt, now);
			return unit === "now" ? t("time.now") : t(`time.${unit}`, { n });
		}
		/** Hover-card variant: distances wrap in the ago template; the now bucket stays bare (no "now ago"). */
		function hoverTimeLabel(updatedAt, now, t) {
			const { unit, n } = (0, _deepseek_ai_dsh_client_ui_primitives.relativeTime)(updatedAt, now);
			return unit === "now" ? t("time.now") : t("time.ago", { t: t(`time.${unit}`, { n }) });
		}
		/**
		* Absolute creation time through the dictionary's date template (the message
		* clock pattern): `toLocaleString` would follow the browser language, not the
		* app locale, and produce mixed-language text after a switch.
		*/
		function createdLabel(createdAt, t) {
			const d = new Date(createdAt);
			const pad2 = (v) => String(v).padStart(2, "0");
			return t("hover.created", { time: `${t("date.ymd", {
				y: d.getFullYear(),
				m: d.getMonth() + 1,
				d: d.getDate()
			})} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` });
		}
		/** Hover-card body: workspace title, display directory path, absolute creation time. */
		function WorkspaceHoverContent({ label, cwd, createdAt, t }) {
			return (0, react_jsx_runtime.jsxs)("div", {
				className: Rows_module_css_default.hoverContent,
				children: [
					(0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverTitle,
						children: label
					}),
					(0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverPath,
						children: cwd
					}),
					(0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverTime,
						children: createdLabel(createdAt, t)
					})
				]
			});
		}
		/** Pointer-position half of a row (insert line above or below). */
		function rowHalf(e) {
			const rect = e.currentTarget.getBoundingClientRect();
			return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
		}
		/**
		* Project (workspace) header row: folder + title;
		* hover reveals the chevron and create button, and dwelling on a real
		* Workspace shows its hover card (the ungrouped bucket has none).
		* `containsCurrent` arrives on the node (derivation fact, no renderer scan).
		* Create and drag follow the Workspace access snapshot. Menu providers own
		* their access checks; the ungrouped bucket has no Workspace menu.
		* @param props.group - derived group node.
		* @param props.containsCurrentDescendant - highlight an ancestor even when its subtree is collapsed.
		* @param props.onToggle - expand/collapse the group.
		* @param props.onCreate - start a frontend Session inside this Workspace.
		* @param props.drag - optional workspace-row drag wiring.
		* @param props.home - host account home for POSIX hover-path abbreviation.
		* @param props.t - the browser root's locale seat.
		* @returns the row element.
		*/
		function ProjectRowItem(props) {
			const workspaceId = props.group.workspaceId;
			return workspaceId === void 0 ? (0, react_jsx_runtime.jsx)(UngroupedProjectRow, { ...props }) : (0, react_jsx_runtime.jsx)(WorkspaceProjectRow, {
				...props,
				workspaceId
			});
		}
		/** The ungrouped bucket's header: no Workspace resource, so starting a Session there asks the global resource. */
		function UngroupedProjectRow(props) {
			const create = props.useRemoteAccess("session/create");
			return (0, react_jsx_runtime.jsx)(ProjectRow, {
				...props,
				access: {
					create,
					reorder: false
				}
			});
		}
		/** A real Workspace's header: every action asks that Workspace's resource. */
		function WorkspaceProjectRow({ workspaceId, ...props }) {
			const { useWorkspaceAccess } = props;
			const access = {
				create: useWorkspaceAccess(workspaceId, "session/create"),
				reorder: useWorkspaceAccess(workspaceId, "workspace/insertBefore")
			};
			return (0, react_jsx_runtime.jsx)(ProjectRow, {
				...props,
				access
			});
		}
		function ProjectRow({ group, containsCurrentDescendant = false, onToggle, onCreate, drag: offeredDrag, home, newShortcut, t, access, openWorkspaceMenu, useContextMenuTarget, useContextMenu }) {
			const { getTriggerProps } = useContextMenu();
			const drag = access.reorder ? offeredDrag : void 0;
			const row = group;
			const label = row.workspaceId === void 0 ? t("group.ungrouped") : row.label;
			const active = containsCurrentDescendant || group.expanded && group.containsCurrent;
			const menuOpen = useContextMenuTarget((target) => target?.kind === "workspace" && target.value.workspaceId === row.workspaceId);
			const dragPreview = (0, _deepseek_ai_dsh_client_ui_primitives.useRowDragPreview)(Rows_module_css_default.dragPreview, DRAG_PREVIEW_PROPERTIES);
			const workspaceMenuTarget = row.workspaceId !== void 0 && row.cwd !== void 0 ? {
				workspaceId: row.workspaceId,
				path: row.cwd
			} : void 0;
			const ownRow = (0, react_jsx_runtime.jsxs)("div", {
				className: clsx(Rows_module_css_default.projectRow, menuOpen && Rows_module_css_default.menuOpen),
				"data-row-key": `workspace:${group.key}`,
				role: "treeitem",
				"aria-expanded": row.expanded,
				onClick: onToggle,
				...getTriggerProps(workspaceMenuTarget === void 0 ? void 0 : {
					kind: "workspace",
					value: {
						...workspaceMenuTarget,
						displayTitle: label
					}
				}),
				draggable: drag !== void 0,
				onDragStart: drag === void 0 ? void 0 : (e) => {
					e.dataTransfer.effectAllowed = "move";
					e.dataTransfer.setData("text/plain", row.key);
					drag.start();
					dragPreview.start(e);
				},
				onDragEnd: () => {
					if (dragPreview.clear()) drag?.end();
				},
				children: [
					(0, react_jsx_runtime.jsx)("span", {
						className: clsx(Rows_module_css_default.slot, Rows_module_css_default.folder, active && Rows_module_css_default.folderActive),
						children: row.expanded ? (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderOpenRegular, {}) : (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderCloseRegular, {})
					}),
					(0, react_jsx_runtime.jsx)("span", {
						className: clsx(Rows_module_css_default.slot, Rows_module_css_default.chevron),
						children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconTriangleRightFillRegular, { className: clsx(Rows_module_css_default.arrow, row.expanded && Rows_module_css_default.arrowOpen) })
					}),
					(0, react_jsx_runtime.jsx)("span", {
						className: Rows_module_css_default.projectText,
						children: (0, react_jsx_runtime.jsx)("span", {
							className: Rows_module_css_default.title,
							children: label
						})
					}),
					(0, react_jsx_runtime.jsxs)("span", {
						className: Rows_module_css_default.rowActions,
						children: [workspaceMenuTarget !== void 0 && (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: Rows_module_css_default.iconButton,
							"data-context-menu-trigger": true,
							"aria-label": t("actions.workspace.aria", { name: label }),
							"aria-haspopup": "menu",
							"aria-expanded": menuOpen,
							onClick: (event) => {
								event.stopPropagation();
								const rect = event.currentTarget.getBoundingClientRect();
								openWorkspaceMenu(workspaceMenuTarget.workspaceId, workspaceMenuTarget.path, label, {
									x: rect.left,
									y: rect.bottom
								}, "toggle");
							},
							children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEllipsisOutlineRegular, {})
						}), access.create && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
							label: t("actions.newSession"),
							shortcutKeys: newShortcut?.keys,
							side: "bottom",
							align: "end",
							delayMs: 500,
							portal: true,
							children: (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: Rows_module_css_default.iconButton,
								"aria-keyshortcuts": newShortcut?.aria,
								"aria-label": t("actions.newSession.aria", { name: label }),
								onClick: (e) => {
									e.stopPropagation();
									onCreate();
								},
								children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconNewChatOutlineRegular, { size: 14 })
							})
						})]
					})
				]
			});
			if (row.createdAt === void 0) return ownRow;
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.HoverCard, {
				anchor: ownRow,
				content: (0, react_jsx_runtime.jsx)(WorkspaceHoverContent, {
					label: row.label,
					cwd: row.cwd === void 0 ? void 0 : abbreviateHomePath(row.cwd, home),
					createdAt: row.createdAt,
					t
				}),
				openDelayMs: 800,
				grouped: true,
				disabled: menuOpen,
				copyText: row.cwd,
				copyLabel: t("copy"),
				copiedLabel: t("hover.copied")
			});
		}
		/* v8 ignore next 3 -- closed-union backstop; only reached if the status is forged */
		function assertNever(value) {
			throw new Error(`unknown pending interaction: ${String(value)}`);
		}
		/**
		* Session status presentation; pending interaction is primary and live activity
		* outranks completion reminders.
		*/
		function sessionStatuses(node, t) {
			const subagents = node.runningSubagentCount === 0 ? void 0 : {
				state: "ongoing",
				label: t(node.runningSubagentCount === 1 ? "status.subagentsRunning.one" : "status.subagentsRunning.other", { n: node.runningSubagentCount })
			};
			let pending;
			switch (node.pendingInteraction) {
				case "approval":
					pending = {
						state: "warning",
						label: t("status.waitingApproval"),
						trailingLabel: t("status.compact.approval")
					};
					break;
				case "plan-review":
					pending = {
						state: "warning",
						label: t("status.planReview"),
						trailingLabel: t("status.compact.planReview")
					};
					break;
				case "question":
					pending = {
						state: "warning",
						label: t("status.waitingAnswer"),
						trailingLabel: t("status.compact.answer")
					};
					break;
				case void 0: break;
				/* v8 ignore next -- closed PendingInteractionStatus union */
				default: return assertNever(node.pendingInteraction);
			}
			if (pending !== void 0) return subagents === void 0 ? [pending] : [pending, subagents];
			if (node.running) {
				const primary = {
					state: "ongoing",
					label: t("status.running")
				};
				return subagents === void 0 ? [primary] : [primary, subagents];
			}
			if (subagents !== void 0) return [subagents];
			if (node.completed) return [{
				state: "done",
				label: t("status.completed")
			}];
			return [{
				state: "idle",
				label: t("status.idle")
			}];
		}
		/** Primary status dot plus every status's screen-reader label, shared by the search and session rows. */
		function SessionStatusDots({ statuses }) {
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, { state: statuses[0].state }), statuses.map((status) => (0, react_jsx_runtime.jsx)("span", {
				className: Rows_module_css_default.visuallyHidden,
				children: status.label
			}, status.label))] });
		}
		/** Non-interactive pinned-row marker; the enclosing row remains the only action. */
		function PinnedIndicator({ t }) {
			const label = t("row.pinned");
			return (0, react_jsx_runtime.jsx)("span", {
				className: Rows_module_css_default.pinIndicator,
				role: "img",
				"aria-label": label,
				title: label,
				children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinFillRegular, { size: 14 })
			});
		}
		/**
		* Hover-card body: full title, display working directory, relative time, the Session's own scheduled-task
		* section, and every relevant live status. The task section sits above the
		* status lines so they stay the card's trailing status line.
		*/
		function SessionHoverContent({ node, cwd, now, renderSlot, t }) {
			const statuses = sessionStatuses(node, t).filter((status) => !(node.archived && (status.state === "done" || status.state === "idle")));
			return (0, react_jsx_runtime.jsxs)("div", {
				className: Rows_module_css_default.hoverContent,
				children: [
					(0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverTitle,
						children: displayTitle(node, t)
					}),
					cwd !== void 0 && (0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverPath,
						children: cwd
					}),
					!node.blank && (0, react_jsx_runtime.jsx)("div", {
						className: Rows_module_css_default.hoverTime,
						children: hoverTimeLabel(node.updatedAt, now, t)
					}),
					renderSlot("sidebar.session.row.hover", { sessionId: node.id }),
					statuses.map((status) => (0, react_jsx_runtime.jsxs)("div", {
						className: Rows_module_css_default.hoverStatus,
						children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, { state: status.state }), (0, react_jsx_runtime.jsx)("span", { children: status.label })]
					}, status.label)),
					node.archived && (0, react_jsx_runtime.jsxs)("div", {
						className: clsx(Rows_module_css_default.hoverStatus, Rows_module_css_default.hoverArchived),
						children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 14 }), (0, react_jsx_runtime.jsx)("span", { children: t("row.archived") })]
					})
				]
			});
		}
		/**
		* One flat search result: title, Workspace context, and optional content
		* excerpt. Search navigation opens the session only; it does not address an
		* event inside the conversation. Archived rows carry a hover unarchive
		* button, because search is where the filter surfaces them for recovery.
		* @param props.result - merged local/content search row.
		* @param props.currentId - selected session id.
		* @param props.onOpen - open the selected session.
		* @param props.onUnarchive - unarchive an archived result row.
		* @param props.useSessionAccess - the browser root's Session access Hook; the restore control
		* appears only while the snapshot allows `workspace/unarchiveSession` for that Session.
		* @param props.t - Workspace-browser translation seat.
		* @returns the result row.
		*/
		function SearchResultItem({ result, currentId, onOpen, onUnarchive, useSessionAccess, t }) {
			const selected = result.id === currentId;
			const canUnarchive = useSessionAccess(result.id, "workspace/unarchiveSession");
			const statuses = sessionStatuses(result, t);
			const primaryStatus = statuses[0];
			return (0, react_jsx_runtime.jsxs)("div", {
				className: clsx(Rows_module_css_default.searchResultRow, selected && Rows_module_css_default.selected, result.archived && Rows_module_css_default.archived),
				role: "treeitem",
				"aria-selected": selected,
				"aria-description": result.archived ? t("toast.archivedNotOpenable") : void 0,
				onClick: () => {
					onOpen(result.id);
				},
				children: [(0, react_jsx_runtime.jsxs)("span", {
					className: Rows_module_css_default.searchResultHeading,
					children: [
						(0, react_jsx_runtime.jsx)("span", {
							className: Rows_module_css_default.slot,
							children: !result.archived && primaryStatus.state !== "idle" && (0, react_jsx_runtime.jsx)(SessionStatusDots, { statuses })
						}),
						(0, react_jsx_runtime.jsx)("span", {
							className: Rows_module_css_default.searchResultTitle,
							children: result.title || t("session.untitled")
						}),
						result.archived && canUnarchive && (0, react_jsx_runtime.jsx)("span", {
							className: Rows_module_css_default.rowActions,
							children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
								label: t("actions.unarchive"),
								side: "bottom",
								align: "end",
								delayMs: 500,
								portal: true,
								children: (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: Rows_module_css_default.iconButton,
									"aria-label": t("menu.unarchiveSession"),
									onClick: (e) => {
										e.stopPropagation();
										onUnarchive(result.id);
									},
									children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUnarchiveOutlineRegular, { size: 14 })
								})
							})
						})
					]
				}), (0, react_jsx_runtime.jsxs)("span", {
					className: Rows_module_css_default.searchResultMeta,
					children: [(0, react_jsx_runtime.jsx)("span", {
						className: Rows_module_css_default.searchResultWorkspace,
						children: result.workspace || t("group.ungrouped")
					}), result.snippet !== void 0 && (0, react_jsx_runtime.jsx)("span", {
						className: Rows_module_css_default.searchResultSnippet,
						children: result.snippet
					})]
				})]
			});
		}
		/**
		* One top-level 32px session row: leading 16px cell (status dot, or the
		* leading seat while the row's primary state is idle), title, relative time or
		* compact pending label, and the row actions menu. A row that owns a state dot
		* keeps that cell and renders no seat, so an ambient automation mark never
		* appears beside the row's own state dot. An archived row keeps the cell blank:
		* neither marker renders there, and its live status stays on the hover card.
		* The row accepts Tab focus and opens with unmodified Enter or Space; descendant controls
		* handle their own activation without opening the row.
		* @param props.node - derived session node.
		* @param props.currentId - selected session id (row highlight).
		* @param props.now - epoch ms for relative-time formatting.
		* @param props.onOpen - open a session by id.
		* @param props.onRenameRequest - open the rename dialog from a title double-click (id + current title);
		* called only after a single press on the title since the window last lost focus.
		* @param props.renderSlot - child-seat renderer for the row's action lists
		* (`sidebar.workspaces.session.menu.item` / `sidebar.workspaces.session.row.action`),
		* its leading and trailing decorations, and its hover-card section.
		* @param props.onReveal - scroll this row into view after search navigation, then acknowledge it.
		* @param props.drag - optional row-drag target wiring; blank rows, and rows whose access excludes
		* `workspace/insertSessionBefore`, cannot start a drag.
		* @param props.home - host account home for POSIX hover-path abbreviation.
		* @param props.useSessionAccess - the browser root's Session access Hook; the title double-click
		* renames only while it allows `session/rename`.
		* @param props.t - the browser root's locale seat.
		* @returns the session row.
		*/
		function SessionNodeItem({ node, currentId, now, onOpen, onRenameRequest, renderSlot, openSessionMenu, useContextMenuTarget, useContextMenu, onReveal, drag, home, useSessionAccess, t }) {
			const { getTriggerProps } = useContextMenu();
			const row = node;
			const title = displayTitle(node, t);
			const selected = node.id === currentId;
			const statuses = sessionStatuses(node, t);
			const primaryStatus = statuses[0];
			const showStatus = primaryStatus.state !== "idle";
			const renamable = useSessionAccess(node.id, "session/rename");
			const reorderable = useSessionAccess(node.id, "workspace/insertSessionBefore");
			const draggable = drag !== void 0 && reorderable && !row.blank && !row.archived;
			const menuOpen = useContextMenuTarget((target) => target?.kind === "session" && target.value.sessionId === node.id);
			const dragPreview = (0, _deepseek_ai_dsh_client_ui_primitives.useRowDragPreview)(Rows_module_css_default.dragPreview, DRAG_PREVIEW_PROPERTIES);
			const rowRef = (0, react.useRef)(null);
			const titleRef = (0, react.useRef)(null);
			const renameArmed = (0, react.useRef)(false);
			const disarmRename = (0, react.useRef)(() => {
				renameArmed.current = false;
			}).current;
			const marquee = useTitleMarquee(titleRef);
			(0, react.useEffect)(() => {
				if (menuOpen || rowRef.current?.matches(":hover")) marquee.enter();
				else marquee.leave();
			}, [menuOpen, marquee]);
			(0, react.useEffect)(() => {
				if (onReveal === void 0) return;
				rowRef.current?.scrollIntoView({ block: "nearest" });
				onReveal();
			}, [onReveal]);
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.HoverCard, {
				anchor: (0, react_jsx_runtime.jsxs)("div", {
					ref: rowRef,
					"data-row-key": `session:${node.id}`,
					className: clsx(Rows_module_css_default.sessionRow, selected && Rows_module_css_default.selected, menuOpen && Rows_module_css_default.menuOpen, row.archived && Rows_module_css_default.archived, drag?.marker === "before" && Rows_module_css_default.dropBefore, drag?.marker === "after" && Rows_module_css_default.dropAfter),
					role: "treeitem",
					"aria-selected": selected,
					"aria-description": row.archived ? t("toast.archivedNotOpenable") : void 0,
					tabIndex: 0,
					onClick: () => {
						onOpen(node.id);
					},
					...getTriggerProps(row.blank ? void 0 : {
						kind: "session",
						value: {
							sessionId: node.id,
							displayTitle: row.title
						}
					}, { onKeyDown: (event) => {
						if (event.target !== event.currentTarget || event.key !== "Enter" && event.key !== " ") return;
						if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
						event.preventDefault();
						onOpen(node.id);
					} }),
					onPointerEnter: marquee.enter,
					onPointerLeave: () => {
						if (!menuOpen) marquee.leave();
					},
					draggable,
					onDragStart: !draggable ? void 0 : (e) => {
						e.dataTransfer.effectAllowed = "move";
						e.dataTransfer.setData("text/plain", node.id);
						drag.start();
						dragPreview.start(e);
					},
					onDragEnd: () => {
						if (dragPreview.clear()) drag?.end();
					},
					onDragOver: drag === void 0 ? void 0 : (e) => {
						if (!drag.active) return;
						e.preventDefault();
						e.dataTransfer.dropEffect = "move";
						drag.hover(rowHalf(e));
					},
					onDrop: drag === void 0 ? void 0 : (e) => {
						if (!drag.active) return;
						e.preventDefault();
						drag.drop(rowHalf(e));
					},
					children: [
						(0, react_jsx_runtime.jsx)("span", {
							className: Rows_module_css_default.slot,
							children: !row.archived && !row.blank && (showStatus ? (0, react_jsx_runtime.jsx)(SessionStatusDots, { statuses }) : renderSlot("sidebar.session.row.leading", { sessionId: node.id }))
						}),
						(0, react_jsx_runtime.jsx)("span", {
							ref: titleRef,
							className: Rows_module_css_default.title,
							onMouseDown: (e) => {
								if (e.detail !== 1) return;
								renameArmed.current = true;
								window.addEventListener("blur", disarmRename, { once: true });
							},
							onDoubleClick: row.blank || !renamable ? void 0 : (e) => {
								e.stopPropagation();
								if (!renameArmed.current) return;
								renameArmed.current = false;
								onRenameRequest(node.id, row.title);
							},
							children: title
						}),
						!row.blank && (0, react_jsx_runtime.jsxs)("span", {
							className: Rows_module_css_default.rowResting,
							children: [
								(0, react_jsx_runtime.jsx)("span", {
									className: clsx(Rows_module_css_default.time, primaryStatus.trailingLabel === void 0 && Rows_module_css_default.timestamp),
									"aria-hidden": primaryStatus.trailingLabel === void 0 ? void 0 : true,
									children: primaryStatus.trailingLabel ?? timeLabel(row.updatedAt, now, t)
								}),
								renderSlot("sidebar.session.row.trailing", { sessionId: node.id }),
								row.pinned && !row.archived && (0, react_jsx_runtime.jsx)(PinnedIndicator, { t })
							]
						}),
						!row.blank && (0, react_jsx_runtime.jsxs)("span", {
							className: Rows_module_css_default.rowActions,
							onClick: (e) => {
								e.stopPropagation();
							},
							children: [(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: Rows_module_css_default.iconButton,
								"aria-label": t("actions.session.aria", { name: title }),
								onPointerDown: (event) => {
									event.stopPropagation();
								},
								"data-context-menu-trigger": "",
								onClick: (event) => {
									event.currentTarget.focus({ preventScroll: true });
									const rect = event.currentTarget.getBoundingClientRect();
									openSessionMenu(node.id, row.title, {
										x: rect.left,
										y: rect.bottom
									}, "toggle");
								},
								children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEllipsisOutlineRegular, {})
							}), (0, react_jsx_runtime.jsx)("span", {
								className: Rows_module_css_default.rowQuickActions,
								children: renderSlot("sidebar.workspaces.session.row.action", {
									sessionId: node.id,
									displayTitle: row.title
								})
							})]
						})
					]
				}),
				content: (0, react_jsx_runtime.jsx)(SessionHoverContent, {
					node,
					cwd: row.cwd === void 0 ? void 0 : abbreviateHomePath(row.cwd, home),
					now,
					renderSlot,
					t
				}),
				openDelayMs: 800,
				grouped: true,
				disabled: menuOpen || drag?.active === true,
				copyText: row.blank || row.title === "" ? void 0 : row.title,
				copyLabel: t("copy"),
				copiedLabel: t("hover.copied")
			});
		}
		//#endregion
		//#region lib/types/client/path-suffix.js
		/** Path suffixes that tell same-titled Workspaces apart. */
		/**
		* Map each Workspace whose display title another listed Workspace shares to
		* the shortest run of trailing path segments that no other same-titled
		* Workspace's path ends with, keeping the path's own separators. Workspaces
		* with a unique title get no entry.
		* @param workspaces - id, display title, and canonical path of each listed Workspace.
		* @returns distinguishing suffix by Workspace id.
		*/
		function distinguishingPathSuffixes(workspaces) {
			const rows = workspaces.map((workspace) => ({
				...workspace,
				parts: workspace.path.split(/([\\/])/)
			}));
			const suffix = (parts, count) => parts.slice(-(2 * count - 1)).join("");
			const suffixes = /* @__PURE__ */ new Map();
			for (const row of rows) {
				const peers = rows.filter((other) => other !== row && other.title === row.title);
				if (peers.length === 0) continue;
				let count = 1;
				while (2 * count - 1 < row.parts.length && (suffix(row.parts, count) === "" || peers.some((peer) => suffix(peer.parts, count) === suffix(row.parts, count)))) count++;
				suffixes.set(row.id, suffix(row.parts, count));
			}
			return suffixes;
		}
		//#endregion
		//#region WorkspacePicker.module.css
		const css = ".dshSgPicker_modalAction{min-width:72px}.dshSgPicker_modalError,.dshSgPicker_menuStatus{margin-top:8px;font-size:12px;line-height:18px}.dshSgPicker_modalError{color:var(--dsw-alias-state-error-primary)}.dshSgPicker_menuStatus,.dshSgPicker_pathSuffix{color:var(--dsw-alias-label-secondary)}.dshSgPicker_disambiguated{gap:4px;min-width:0;display:flex}.dshSgPicker_title,.dshSgPicker_pathSuffix{text-overflow:ellipsis;min-width:0;overflow:hidden}.dshSgPicker_pathSuffix{flex:none;max-width:75%}";
		const tagId = "@koishi/dsh-smart-session-groups/WorkspacePicker.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@koishi/dsh-smart-session-groups";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var WorkspacePicker_module_css_default = {
			"disambiguated": "dshSgPicker_disambiguated",
			"menuStatus": "dshSgPicker_menuStatus",
			"modalAction": "dshSgPicker_modalAction",
			"modalError": "dshSgPicker_modalError",
			"pathSuffix": "dshSgPicker_pathSuffix",
			"title": "dshSgPicker_title"
		};
		//#endregion
		//#region lib/types/client/WorkspacePicker.js
		const ADD_WORKSPACE = "::add-workspace";
		/**
		* Render the pick menu plus the adoption error dialog.
		* @param props - owner-controlled flow props.
		* @returns menu + dialog elements.
		*/
		function WorkspacePickFlow({ t, open, anchorRef, useWorkspaces, createWorkspace, useDirectoryFlow, renderDirectoryFlow, onPick, onClose, addOnly = false, onBusyChange, side = "bottom", selectedId }) {
			const workspaceSnapshot = useWorkspaces((state) => state);
			const workspaces = workspaceSnapshot.items;
			const getAnchorRect = (0, react.useCallback)(() => anchorRef?.current?.getBoundingClientRect() ?? null, [anchorRef]);
			const [errorOpen, setErrorOpen] = (0, react.useState)(false);
			const [modalError, setModalError] = (0, react.useState)(null);
			const [flowOpen, setFlowOpen] = (0, react.useState)(false);
			const [pickingFolder, setPickingFolder] = (0, react.useState)(false);
			const flowBusy = flowOpen || pickingFolder;
			(0, react.useEffect)(() => {
				onBusyChange?.(flowBusy);
			}, [flowBusy, onBusyChange]);
			const flowAvailable = useDirectoryFlow((occupied) => occupied);
			(0, react.useEffect)(() => {
				if (flowOpen && !flowAvailable) setFlowOpen(false);
			}, [flowOpen, flowAvailable]);
			const addEntries = flowAvailable ? [{
				id: ADD_WORKSPACE,
				label: t("menu.addWorkspace"),
				icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlusOutlineRegular, { size: 16 }),
				disabled: flowBusy
			}] : [];
			const pinAdd = !addOnly && workspaces.length > 0;
			const defaultWorkspaceName = t("workspace.defaultName");
			const listed = (0, react.useMemo)(() => {
				if (!pinAdd) return [];
				const rows = workspaces.map((workspace) => ({
					id: workspace.workspaceId,
					title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName),
					path: workspace.path
				}));
				const suffixes = distinguishingPathSuffixes(rows);
				return rows.map((row) => ({
					...row,
					suffix: suffixes.get(row.id)
				}));
			}, [
				pinAdd,
				workspaces,
				defaultWorkspaceName
			]);
			const items = pinAdd ? listed.map(({ id, title, path, suffix }) => ({
				id,
				label: suffix === void 0 ? title : (0, react_jsx_runtime.jsxs)("span", {
					className: WorkspacePicker_module_css_default.disambiguated,
					title: path,
					children: [
						(0, react_jsx_runtime.jsx)("span", {
							className: WorkspacePicker_module_css_default.title,
							children: title
						}),
						" ",
						(0, react_jsx_runtime.jsx)("span", {
							className: WorkspacePicker_module_css_default.pathSuffix,
							children: suffix
						})
					]
				}),
				icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderCloseRegular, { size: 16 }),
				disabled: flowBusy
			})) : addEntries;
			const menuIsEmpty = items.length === 0;
			const closeModal = () => {
				setErrorOpen(false);
				setModalError(null);
			};
			/** Adopt a picked directory; failures land in the folder-error dialog (Choose again reopens the flow). */
			const adoptDirectory = (path) => createWorkspace({ path }).then((workspace) => {
				setFlowOpen(false);
				onPick(workspace.workspaceId);
			}).catch((reason) => {
				setModalError(reason instanceof Error ? reason.message : String(reason));
				setFlowOpen(false);
				setErrorOpen(true);
			});
			const openDirectoryFlow = (0, react.useCallback)(() => {
				onClose();
				setErrorOpen(false);
				setModalError(null);
				setFlowOpen(true);
			}, [onClose]);
			const listSettled = addOnly || workspaceSnapshot.phase === "ready";
			const addIsTheOnlyEntry = !pinAdd && listSettled && addEntries.length === 1;
			(0, react.useEffect)(() => {
				if (open && addIsTheOnlyEntry && !flowBusy) openDirectoryFlow();
			}, [
				open,
				addIsTheOnlyEntry,
				flowBusy,
				openDirectoryFlow
			]);
			/** Owner side of the flow conversation: adopt keeps the flow open (busy) until the Host answers. */
			const flowOwner = {
				open: flowOpen,
				busy: pickingFolder,
				onPicked: (path) => {
					setPickingFolder(true);
					adoptDirectory(path).finally(() => {
						setPickingFolder(false);
					});
				},
				onCancel: () => {
					setFlowOpen(false);
				},
				onError: (message) => {
					setFlowOpen(false);
					setModalError(message);
					setErrorOpen(true);
				}
			};
			const handleSelect = (id) => {
				if (id === ADD_WORKSPACE) {
					openDirectoryFlow();
					return;
				}
				onPick(id);
			};
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
					open: open && !addIsTheOnlyEntry && !menuIsEmpty,
					anchor: null,
					items,
					...pinAdd ? { footer: addEntries } : {},
					selectedId,
					onSelect: handleSelect,
					onClose,
					side,
					portal: true,
					getAnchorRect
				}),
				open && !addIsTheOnlyEntry && !menuIsEmpty && workspaceSnapshot.phase === "pending" && (0, react_jsx_runtime.jsx)("div", {
					className: WorkspacePicker_module_css_default.menuStatus,
					role: "status",
					children: t("picker.loading")
				}),
				renderDirectoryFlow(flowOwner),
				(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: errorOpen,
					onClose: closeModal,
					closeLabel: t("close"),
					title: t("folderError.title"),
					footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "outline",
						className: WorkspacePicker_module_css_default.modalAction,
						onClick: closeModal,
						children: t("cancel")
					}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "primary",
						className: WorkspacePicker_module_css_default.modalAction,
						disabled: !flowAvailable,
						onClick: openDirectoryFlow,
						children: t("folderError.retry")
					})] }),
					children: (0, react_jsx_runtime.jsx)("div", {
						className: WorkspacePicker_module_css_default.modalError,
						role: "alert",
						children: modalError
					})
				})
			] });
		}
		/**
		* The conversation empty-state registration: adapts the owner share to the
		* core flow (all state and semantics live in the flow / the owner).
		* @param props - empty-state slot props (owner share + injected creation callback).
		* @returns the flow element.
		*/
		function WorkspacePicker({ open, anchorRef, useWorkspaces, selectedId, onPick, onClose, createWorkspace, useDirectoryFlow, renderSlot, t }) {
			return (0, react_jsx_runtime.jsx)(WorkspacePickFlow, {
				t,
				open,
				anchorRef,
				useWorkspaces,
				createWorkspace,
				useDirectoryFlow,
				renderDirectoryFlow: (owner) => renderSlot("conversation.hero.workspace.directoryFlow", owner),
				selectedId,
				onPick,
				onClose
			});
		}
		//#endregion
		//#region lib/types/client/rows/WorkspaceBrowser.js
		/**
		* The workspace/session browsing region filling the sidebar shell's
		* `sidebar.workspaces` hole: section header (title + view options + add
		* workspace), search, the grouped tree or flat list, and the workspace
		* dialogs. Wide state renders the full browser; rail state renders the two
		* region icons (search / add workspace) as 36px controls on the shell's shared
		* rail entry path, each requesting expansion through the owner share. Adding
		* is the header button's one action, so it raises the directory flow with no
		* menu in between; the flow and its error dialog live in WorkspacePicker
		* (same package — direct composition, no slot between them). A Session row's
		* "..." menu and hover buttons are the `sidebar.workspaces.session.menu.item`
		* and `sidebar.workspaces.session.row.action` lists rendered through this
		* entry's `renderSlot`; the actions in them, this package's own included,
		* are slot entries with their own behavior, so this component threads no
		* action callbacks and hosts no action surface.
		*/
		/**
		* Column slide length (--ds-transition-duration-slow): rail-search focus waits it out —
		* focus() forces a synchronous layout and would jank the slide.
		*/
		const EXPAND_SLIDE_MS = 300;
		/** Pause between the latest keystroke and a Host content-search request. */
		const SEARCH_DEBOUNCE_MS = 250;
		/** `session.search` wire bound, measured in JavaScript UTF-16 code units. */
		const SEARCH_QUERY_MAX_CODE_UNITS = 500;
		/** Non-blank Session rows visible per Workspace while no Session raises its watermark. */
		const SESSION_WATERMARK_BASE = 5;
		/** Highest watermark that attention-bearing Sessions raise automatically; Show more and search reveals may exceed it. */
		const SESSION_WATERMARK_AUTO_MAX = 50;
		/** Show the blank row plus the first `watermark` non-blank rows, in list order. */
		function watermarkRows(sessions, watermark) {
			let count = 0;
			const rows = sessions.filter((session) => {
				if (session.blank) return true;
				count += 1;
				return count <= watermark;
			});
			return {
				rows,
				hiddenCount: sessions.length - rows.length
			};
		}
		/**
		* Smallest watermark that covers every non-blank row within the automatic maximum that is running, has a running
		* child, awaits the user, carries an unread completion, or is current, and the reveal target at any position.
		*/
		function requiredWatermark(sessions, current, revealSessionId) {
			let index = 0;
			let required = 0;
			for (const session of sessions) {
				if (session.blank) continue;
				index += 1;
				if (index <= SESSION_WATERMARK_AUTO_MAX && (session.running || session.runningSubagentCount > 0 || session.pendingInteraction !== void 0 || session.completed || session.id === current) || session.id === revealSessionId) required = index;
			}
			return required;
		}
		/** Raise each listed group's watermark to its requirement; returns `marks` itself when nothing rises. */
		function raiseWatermarks(marks, required) {
			let raised = marks;
			for (const [key, watermark] of required) if (watermark > (raised[key] ?? SESSION_WATERMARK_BASE)) raised = {
				...raised,
				[key]: watermark
			};
			return raised;
		}
		/** Keep controlled input and RPC payload inside the session.search wire contract. */
		function sanitizeSearchQuery(value) {
			const withoutNul = value.replaceAll("\0", "");
			if (withoutNul.length <= SEARCH_QUERY_MAX_CODE_UNITS) return withoutNul;
			let end = SEARCH_QUERY_MAX_CODE_UNITS;
			const last = withoutNul.charCodeAt(end - 1);
			const next = withoutNul.charCodeAt(end);
			if (last >= 55296 && last <= 56319 && next >= 56320 && next <= 57343) end--;
			return withoutNul.slice(0, end);
		}
		/**
		* Accept the native drag at document level while a row drag is active: row
		* hover still owns the insertion marker, and releasing outside the list must
		* not be rendered as a rejected drop before dragend commits that last marker.
		*/
		function useNativeDragAcceptance(active) {
			(0, react.useEffect)(() => {
				if (!active) return;
				const acceptDrag = (event) => {
					event.preventDefault();
					if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "move";
				};
				const acceptDrop = (event) => {
					event.preventDefault();
				};
				document.addEventListener("dragover", acceptDrag);
				document.addEventListener("drop", acceptDrop);
				return () => {
					document.removeEventListener("dragover", acceptDrag);
					document.removeEventListener("drop", acceptDrop);
				};
			}, [active]);
		}
		/** Grouping, ordering, and archived-filter menu; own open state so it resets with the wide chrome. */
		function ViewOptionsMenu({ groupBy, orderBy, archivedFilter, onGroupPick, onOrderPick, onArchivedFilterPick, t }) {
			const [open, setOpen] = (0, react.useState)(false);
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
				open,
				onClose: () => {
					setOpen(false);
				},
				items: [
					{
						type: "label",
						id: "group-by",
						text: t("groupBy.label")
					},
					{
						id: "workspace",
						label: t("groupBy.workspace"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderCloseRegular, {})
					},
					{
						id: "workspace-tree",
						label: t("groupBy.workspaceTree"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWorkspaceTreeOutlineRegular, {})
					},
					{
						id: "flat",
						label: t("groupBy.flat"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFlatListOutlineRegular, {})
					},
					{
						type: "separator",
						id: "order-by-separator"
					},
					{
						type: "label",
						id: "order-by",
						text: t("orderBy.label")
					},
					{
						id: "manual",
						label: t("orderBy.manual"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronsUpDownOutlineRegular, {})
					},
					{
						id: "updated",
						label: t("orderBy.updated"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconClockOutlineRegular, {})
					},
					{
						type: "separator",
						id: "archived-filter-separator"
					},
					{
						type: "label",
						id: "filter-by",
						text: t("filterBy.label")
					},
					{
						id: "hide-archived",
						label: t("viewOptions.hideArchived"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOffOutlineRegular, {})
					},
					{
						id: "show-archived",
						label: t("viewOptions.showArchived"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconQueueOutlineRegular, {})
					},
					{
						id: "only-archived",
						label: t("viewOptions.onlyArchived"),
						icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveCheckOutlineRegular, {})
					}
				],
				selectedIds: [
					groupBy,
					orderBy,
					{
						default: "hide-archived",
						show: "show-archived",
						only: "only-archived"
					}[archivedFilter]
				],
				onSelect: (id) => {
					if (id === "workspace" || id === "workspace-tree" || id === "flat") onGroupPick(id);
					else if (id === "manual" || id === "updated") onOrderPick(id);
					else if (id === "hide-archived") onArchivedFilterPick("default");
					else if (id === "show-archived") onArchivedFilterPick("show");
					else if (id === "only-archived") onArchivedFilterPick("only");
					setOpen(false);
				},
				align: "end",
				dense: true,
				listClassName: WorkspaceBrowser_module_css_default.viewOptionsMenu,
				portal: true,
				anchor: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
					label: t("viewOptions.label"),
					side: "bottom",
					delayMs: 500,
					portal: true,
					children: (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: clsx(WorkspaceBrowser_module_css_default.iconButton, WorkspaceBrowser_module_css_default.wide),
						"aria-label": t("viewOptions.label"),
						onClick: () => {
							setOpen((v) => !v);
						},
						children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSlidersTwoOutlineRegular, {})
					})
				})
			});
		}
		/** Apply a visible drop to the complete account without removing hidden members. */
		function sessionDragOrder(order, rows, drag, over) {
			const source = rows.find((row) => row.id === drag.sessionId);
			const target = rows.find((row) => row.id === over.id);
			if (source === void 0 || target === void 0 || source.blank || source.pinned !== drag.pinned || target.pinned !== drag.pinned || source.id === target.id || !order.includes(source.id)) return;
			const section = rows.filter((row) => row.pinned === drag.pinned);
			const sourceIndex = section.findIndex((row) => row.id === source.id);
			if (section.filter((row) => row.id !== source.id).findIndex((row) => row.id === target.id) + (over.half === "after" ? 1 : 0) === sourceIndex) return;
			const next = order.filter((id) => id !== source.id);
			const targetIndex = next.indexOf(target.id);
			if (targetIndex === -1) return;
			next.splice(targetIndex + (over.half === "after" ? 1 : 0), 0, source.id);
			return pinCurrentBlank(next, rows.find((row) => row.blank)?.id);
		}
		/** Resolve an insertion side across the Workspace header, descendants, and Sessions. */
		function workspaceGroupHalf(e) {
			const rect = e.currentTarget.getBoundingClientRect();
			return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
		}
		/** The list-empty placeholder — a glyph over the text; the archived-only view names its filter and offers the way back. */
		function EmptySessions({ rowState, onLeaveArchivedOnly, t }) {
			const archivedOnly = rowState.archivedFilter === "only";
			return (0, react_jsx_runtime.jsxs)("div", {
				className: WorkspaceBrowser_module_css_default.emptyState,
				"data-row-key": "empty",
				children: [
					archivedOnly ? (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 24 }) : (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconQueueOutlineRegular, { size: 24 }),
					(0, react_jsx_runtime.jsx)("div", { children: archivedOnly ? t("empty.noneArchived") : t("empty.none") }),
					archivedOnly && (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: WorkspaceBrowser_module_css_default.emptyAction,
						onClick: onLeaveArchivedOnly,
						children: t("empty.viewOthers")
					})
				]
			});
		}
		/** The scrolling session tree; unmounting drops the sessions subscription and the session watermarks. */
		function SessionTree({ list, useSessionStatus, startSession, open, workspaces, ungroupedSessionIds, rowState, onLeaveArchivedOnly, workspaceReady, animationResetKey, usePanelInfo, useRemoteAccess, useSessionAccess, useWorkspaceAccess, onSessionRenameRequest, renderSlot, openSessionMenu, openWorkspaceMenu, useContextMenuTarget, useContextMenu, insertWorkspaceBefore, nestWorkspaces, groupExpansion, setGroupExpanded, setSessionOrder, home, t, revealSessionId, onSessionRevealed, shortcuts }) {
			const panelActive = usePanelInfo((info) => info.activePanelId !== null);
			const statuses = useSessionStatus((s) => s);
			const current = panelActive ? void 0 : Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
			const revealGroup = revealSessionId === void 0 || !workspaceReady ? void 0 : owningGroupKey(workspaces, revealSessionId);
			const [storedWatermarks, setStoredWatermarks] = (0, react.useState)({});
			const [watermarkMotionKey, setWatermarkMotionKey] = (0, react.useState)(0);
			const [drag, setDrag] = (0, react.useState)(null);
			const sessionDropCommitted = (0, react.useRef)(false);
			const [workspaceDrag, setWorkspaceDrag] = (0, react.useState)(null);
			const workspaceDropCommitted = (0, react.useRef)(false);
			const nativeDragActive = drag !== null || workspaceDrag !== null;
			useNativeDragAcceptance(nativeDragActive);
			const currentGroup = current === void 0 || !workspaceReady ? void 0 : owningGroupKey(workspaces, current);
			(0, react.useEffect)(() => {
				if (current === void 0 || currentGroup === void 0 || Object.hasOwn(groupExpansion, currentGroup)) return;
				setGroupExpanded(currentGroup, true);
			}, [
				current,
				currentGroup,
				setGroupExpanded,
				groupExpansion
			]);
			const parents = (0, react.useMemo)(() => {
				if (!nestWorkspaces) return /* @__PURE__ */ new Map();
				const keysByPath = new Map(workspaces.map((workspace) => [workspace.path, workspace.workspaceId]));
				const paths = [...keysByPath.keys()];
				return new Map(workspaces.map((workspace) => {
					const path = owningParentFolder(workspace.path, paths);
					return [workspace.workspaceId, path === void 0 ? void 0 : keysByPath.get(path)];
				}));
			}, [nestWorkspaces, workspaces]);
			const currentAncestors = (0, react.useMemo)(() => {
				const keys = /* @__PURE__ */ new Set();
				for (let key = currentGroup === void 0 ? void 0 : parents.get(currentGroup); key !== void 0; key = parents.get(key)) keys.add(key);
				return keys;
			}, [currentGroup, parents]);
			const expandedGroups = (0, react.useMemo)(() => {
				const ancestorKeys = new Set(parents.values());
				return [...workspaces.map((workspace) => workspace.workspaceId), ""].filter((key) => groupExpansion[key] ?? ancestorKeys.has(key));
			}, [
				groupExpansion,
				parents,
				workspaces
			]);
			const groups = (0, react.useMemo)(() => deriveGroups(list, workspaces, rowState, statuses, {
				expandedGroups,
				ungroupedOrder: ungroupedSessionIds
			}), [
				list,
				workspaces,
				rowState,
				statuses,
				expandedGroups,
				ungroupedSessionIds
			]);
			(0, react.useEffect)(() => {
				for (let key = revealGroup; key !== void 0; key = parents.get(key)) if (groupExpansion[key] === false || key === revealGroup && groupExpansion[key] !== true) setGroupExpanded(key, true);
			}, [
				groupExpansion,
				parents,
				revealGroup,
				setGroupExpanded
			]);
			const baselines = new Map(groups.map((group) => [group.key, Math.max(SESSION_WATERMARK_BASE, requiredWatermark(group.sessions, current, group.key === revealGroup ? revealSessionId : void 0))]));
			const foldedKeys = new Set(groups.filter((group) => !group.expanded).map((group) => group.key));
			const underFoldedAncestor = (key) => {
				for (let owner = parents.get(key); owner !== void 0; owner = parents.get(owner)) if (foldedKeys.has(owner)) return true;
				return false;
			};
			const requiredWatermarks = new Map([...baselines].filter(([key]) => !underFoldedAncestor(key)));
			const sessionWatermarks = raiseWatermarks(storedWatermarks, requiredWatermarks);
			if (sessionWatermarks !== storedWatermarks) setStoredWatermarks((marks) => raiseWatermarks(marks, requiredWatermarks));
			const dropWatermarks = (drop) => {
				if (!Object.keys(storedWatermarks).some(drop)) return;
				setStoredWatermarks((marks) => Object.fromEntries(Object.entries(marks).filter(([key]) => !drop(key))));
				setWatermarkMotionKey((key) => key + 1);
			};
			const withinGroup = (key, root) => {
				for (let owner = key; owner !== void 0; owner = parents.get(owner)) if (owner === root) return true;
				return false;
			};
			const now = Date.now();
			const commitSessionDrag = (activeDrag, over) => {
				if (sessionDropCommitted.current) return;
				sessionDropCommitted.current = true;
				setDrag(null);
				const group = groups.find((candidate) => candidate.key === activeDrag.accountKey);
				if (group === void 0) return;
				if (over.id === activeDrag.sessionId) return;
				const accountSessionIds = activeDrag.accountKey === "" ? ungroupedSessionIds : workspaces.find((workspace) => workspace.workspaceId === activeDrag.accountKey)?.sessionIds;
				if (accountSessionIds === void 0) return;
				const renderedSessions = watermarkRows(group.sessions, sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE).rows;
				const nextOrder = sessionDragOrder(accountSessionIds, renderedSessions, activeDrag, over);
				if (nextOrder !== void 0) setSessionOrder(activeDrag.accountKey, nextOrder);
			};
			const commitWorkspaceDrag = (activeDrag, over) => {
				if (workspaceDropCommitted.current) return;
				workspaceDropCommitted.current = true;
				setWorkspaceDrag(null);
				const owner = parents.get(activeDrag.workspaceId);
				const siblings = workspaces.filter((workspace) => parents.get(workspace.workspaceId) === owner);
				const rowIndex = siblings.findIndex((workspace) => workspace.workspaceId === over.id);
				if (rowIndex === -1) return;
				const anchor = over.half === "before" ? over.id : siblings[rowIndex + 1]?.workspaceId;
				if (anchor === activeDrag.workspaceId) return;
				const sourceIndex = siblings.findIndex((workspace) => workspace.workspaceId === activeDrag.workspaceId);
				const anchorIndex = anchor === void 0 ? siblings.length : siblings.findIndex((workspace) => workspace.workspaceId === anchor);
				if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return;
				insertWorkspaceBefore(activeDrag.workspaceId, anchor).catch((reason) => {
					console.warn("workspace reorder rejected:", reason);
				});
			};
			const childrenByParent = (0, react.useMemo)(() => {
				const rendered = new Set(groups.map((group) => group.key));
				const children = /* @__PURE__ */ new Map();
				for (const group of groups) {
					let parent = parents.get(group.key);
					while (parent !== void 0 && !rendered.has(parent)) parent = parents.get(parent);
					const siblings = children.get(parent);
					if (siblings === void 0) children.set(parent, [group]);
					else siblings.push(group);
				}
				return children;
			}, [groups, parents]);
			const rootGroups = childrenByParent.get(void 0) ?? [];
			const workspaceDropAtListStart = rootGroups[0]?.workspaceId !== void 0 && workspaceDrag?.over?.id === rootGroups[0].workspaceId && workspaceDrag.over.half === "before";
			const rowKeys = groups.length === 0 ? ["empty"] : [];
			const renderGroup = (group, depth) => {
				const workspaceId = group.workspaceId;
				const children = childrenByParent.get(group.key) ?? [];
				const compatibleDrag = workspaceDrag !== null && parents.get(workspaceDrag.workspaceId) === parents.get(group.key);
				const watermark = sessionWatermarks[group.key] ?? SESSION_WATERMARK_BASE;
				const collapsed = watermarkRows(group.sessions, baselines.get(group.key) ?? SESSION_WATERMARK_BASE);
				const visible = watermarkRows(group.sessions, watermark);
				const sessionsExpanded = visible.hiddenCount === 0;
				rowKeys.push(`workspace:${group.key}`);
				const childRows = group.expanded ? children.map((child) => renderGroup(child, depth + 1)) : [];
				const sessions = workspaceId === void 0 ? visible.rows : group.sessions;
				for (const node of sessions) rowKeys.push(`session:${node.id}`);
				if (collapsed.hiddenCount > 0) rowKeys.push(`overflow:${group.key}`);
				const workspaceMarker = workspaceId !== void 0 && workspaceDrag?.over?.id === workspaceId ? workspaceDrag.over.half : null;
				const workspaceDragProps = workspaceId === void 0 ? void 0 : {
					start: () => {
						workspaceDropCommitted.current = false;
						setWorkspaceDrag({
							workspaceId,
							over: null
						});
					},
					end: () => {
						if (workspaceDrag?.over !== null && workspaceDrag?.over !== void 0) commitWorkspaceDrag(workspaceDrag, workspaceDrag.over);
						else setWorkspaceDrag(null);
						workspaceDropCommitted.current = false;
					}
				};
				const hoverWorkspace = workspaceId === void 0 || !compatibleDrag ? void 0 : (half) => {
					setWorkspaceDrag((active) => active === null ? active : {
						...active,
						over: {
							id: workspaceId,
							half
						}
					});
				};
				const dropWorkspace = workspaceId === void 0 || !compatibleDrag ? void 0 : (half) => {
					commitWorkspaceDrag(workspaceDrag, {
						id: workspaceId,
						half
					});
				};
				return (0, react_jsx_runtime.jsxs)("div", {
					style: { "--dsh-workspace-indent": `${depth * 12}px` },
					className: clsx(WorkspaceBrowser_module_css_default.groupSection, workspaceMarker === "before" && WorkspaceBrowser_module_css_default.workspaceDropBefore, workspaceMarker === "after" && WorkspaceBrowser_module_css_default.workspaceDropAfter),
					onDragOver: workspaceDrag === null ? void 0 : (e) => {
						e.preventDefault();
						if (hoverWorkspace === void 0 && parents.get(group.key) !== void 0) return;
						e.stopPropagation();
						if (hoverWorkspace === void 0) {
							e.dataTransfer.dropEffect = "none";
							if (workspaceDrag.over !== null) setWorkspaceDrag({
								...workspaceDrag,
								over: null
							});
						} else {
							e.dataTransfer.dropEffect = "move";
							hoverWorkspace(workspaceGroupHalf(e));
						}
					},
					onDrop: workspaceDrag === null ? void 0 : (e) => {
						e.preventDefault();
						if (dropWorkspace === void 0 && parents.get(group.key) !== void 0) return;
						e.stopPropagation();
						if (dropWorkspace === void 0) {
							workspaceDropCommitted.current = true;
							setWorkspaceDrag(null);
						} else dropWorkspace(workspaceGroupHalf(e));
					},
					children: [
						(0, react_jsx_runtime.jsx)(ProjectRowItem, {
							newShortcut: shortcuts.find((row) => row.id === "session.new"),
							group,
							openWorkspaceMenu,
							useContextMenu,
							useContextMenuTarget,
							useRemoteAccess,
							useWorkspaceAccess,
							containsCurrentDescendant: currentAncestors.has(group.key),
							home,
							t,
							onToggle: () => {
								if (group.expanded) dropWatermarks((key) => withinGroup(key, group.key));
								setGroupExpanded(group.key, !group.expanded);
							},
							onCreate: () => {
								if (group.workspaceId !== void 0) {
									setGroupExpanded(group.key, true);
									startSession(group.workspaceId);
								}
							},
							drag: workspaceDragProps
						}),
						childRows.length > 0 && (0, react_jsx_runtime.jsx)("div", {
							role: "group",
							children: childRows
						}),
						renderSmartWorkspaceSessions({ workspaceId, expanded: group.expanded, nodes: group.sessions, fallbackNodes: visible.rows, currentId: current, revealSessionId, orderBy: rowState.orderBy }, (node, smartDrag) => {
							const sameGroupDrag = drag !== null && drag.accountKey === group.key;
							const compatibleTarget = sameGroupDrag && drag.pinned === node.pinned;
							const normalizeHalf = (half) => node.blank ? "after" : half;
							const dragProps = {
								start: () => {
									sessionDropCommitted.current = false;
									setDrag({
										accountKey: group.key,
										sessionId: node.id,
										pinned: node.pinned,
										over: null
									});
								},
								active: compatibleTarget,
								marker: sameGroupDrag && drag.over?.id === node.id ? drag.over.half : null,
								hover: (half) => {
									/* v8 ignore next -- narrowing guard: Rows gates hover on `active`, which is false while the drag state is null. */
									setDrag((d) => d === null ? d : {
										...d,
										over: {
											id: node.id,
											half: normalizeHalf(half)
										}
									});
								},
								drop: (half) => {
									/* v8 ignore next -- narrowing guard: Rows gates drop on `active`, which is false while the drag state is null. */
									if (drag === null) return;
									commitSessionDrag(drag, {
										id: node.id,
										half: normalizeHalf(half)
									});
								},
								end: () => {
									if (drag?.over !== null && drag?.over !== void 0) commitSessionDrag(drag, drag.over);
									else setDrag(null);
									sessionDropCommitted.current = false;
								}
							};
							return (0, react_jsx_runtime.jsx)(SessionNodeItem, {
								node,
								currentId: current,
								now,
								onOpen: open,
								onRenameRequest: onSessionRenameRequest,
								renderSlot,
								openSessionMenu,
								useContextMenu,
								useContextMenuTarget,
								onReveal: node.id === revealSessionId && group.key === revealGroup ? () => {
									onSessionRevealed(node.id);
								} : void 0,
								drag: smartDrag ?? dragProps,
								home,
								useSessionAccess,
								t
							}, node.id);
						}),
						workspaceId === void 0 && collapsed.hiddenCount > 0 && (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: WorkspaceBrowser_module_css_default.sessionOverflowButton,
							"data-row-key": `overflow:${group.key}`,
							"aria-expanded": sessionsExpanded,
							onClick: () => {
								if (sessionsExpanded) {
									dropWatermarks((key) => key === group.key);
									return;
								}
								setStoredWatermarks((marks) => ({
									...marks,
									[group.key]: visible.hiddenCount <= SESSION_WATERMARK_BASE ? Infinity : watermark + SESSION_WATERMARK_BASE
								}));
								setWatermarkMotionKey((key) => key + 1);
							},
							children: sessionsExpanded ? t("sessions.collapse") : t("sessions.expand", { n: visible.hiddenCount })
						})
					]
				}, group.key);
			};
			const groupRows = rootGroups.map((group) => renderGroup(group, 0));
			return (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.HoverCardGroup, {
				className: clsx(WorkspaceBrowser_module_css_default.treeBody, WorkspaceBrowser_module_css_default.wide),
				children: [
					workspaceDropAtListStart && (0, react_jsx_runtime.jsx)("span", {
						className: WorkspaceBrowser_module_css_default.listTopDropIndicator,
						"aria-hidden": "true"
					}),
					(0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.AnimatedRows, {
						className: clsx(WorkspaceBrowser_module_css_default.list, workspaceDropAtListStart && WorkspaceBrowser_module_css_default.listTopDropActive),
						role: "tree",
						label: t("section.sessions"),
						rowKeys,
						ready: list.phase === "ready" && workspaceReady && !nativeDragActive,
						resetKey: JSON.stringify([animationResetKey, watermarkMotionKey]),
						children: [groups.length === 0 && (0, react_jsx_runtime.jsx)(EmptySessions, {
							rowState,
							onLeaveArchivedOnly,
							t
						}), groupRows]
					}),
					(0, react_jsx_runtime.jsx)("span", { className: WorkspaceBrowser_module_css_default.fade })
				]
			});
		}
		/** The flat "In one list" body: every session is one draggable top-level row. */
		function FlatList({ list, sessionIds, rowState, onLeaveArchivedOnly, useSessionStatus, useSessionAccess, open, onSessionRenameRequest, usePanelInfo, setSessionOrder, workspaceReady, animationResetKey, revealSessionId, onSessionRevealed, renderSlot, openSessionMenu, useContextMenuTarget, useContextMenu, home, t }) {
			const panelActive = usePanelInfo((info) => info.activePanelId !== null);
			const statuses = useSessionStatus((s) => s);
			const rows = (0, react.useMemo)(() => deriveFlat(list, sessionIds, rowState, statuses), [
				list,
				sessionIds,
				rowState,
				statuses
			]);
			const [drag, setDrag] = (0, react.useState)(null);
			const dropCommitted = (0, react.useRef)(false);
			useNativeDragAcceptance(drag !== null);
			const currentId = panelActive ? void 0 : Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
			const commitDrag = (activeDrag, over) => {
				if (dropCommitted.current) return;
				dropCommitted.current = true;
				setDrag(null);
				const nextOrder = sessionDragOrder(sessionIds, rows, activeDrag, over);
				if (nextOrder !== void 0) setSessionOrder(FLAT_SESSION_ORDER_KEY, nextOrder);
			};
			const now = Date.now();
			return (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.HoverCardGroup, {
				className: clsx(WorkspaceBrowser_module_css_default.treeBody, WorkspaceBrowser_module_css_default.wide),
				children: [(0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.AnimatedRows, {
					className: clsx(WorkspaceBrowser_module_css_default.list, WorkspaceBrowser_module_css_default.flatList),
					role: "tree",
					label: t("section.sessions"),
					rowKeys: rows.length === 0 ? ["empty"] : rows.map((row) => `session:${row.id}`),
					ready: list.phase === "ready" && workspaceReady && drag === null,
					resetKey: animationResetKey,
					children: [rows.length === 0 && (0, react_jsx_runtime.jsx)(EmptySessions, {
						rowState,
						onLeaveArchivedOnly,
						t
					}), rows.map((node) => {
						const active = drag !== null && drag.pinned === node.pinned;
						const normalizeHalf = (half) => node.blank ? "after" : half;
						return (0, react_jsx_runtime.jsx)(SessionNodeItem, {
							node,
							currentId,
							now,
							onOpen: open,
							onRenameRequest: onSessionRenameRequest,
							renderSlot,
							openSessionMenu,
							useContextMenu,
							useContextMenuTarget,
							onReveal: node.id === revealSessionId ? () => {
								onSessionRevealed(node.id);
							} : void 0,
							useSessionAccess,
							drag: {
								start: () => {
									dropCommitted.current = false;
									setDrag({
										accountKey: FLAT_SESSION_ORDER_KEY,
										sessionId: node.id,
										pinned: node.pinned,
										over: null
									});
								},
								active,
								marker: active && drag.over?.id === node.id ? drag.over.half : null,
								hover: (half) => {
									setDrag((current) => current === null ? current : {
										...current,
										over: {
											id: node.id,
											half: normalizeHalf(half)
										}
									});
								},
								drop: (half) => {
									if (drag !== null) commitDrag(drag, {
										id: node.id,
										half: normalizeHalf(half)
									});
								},
								end: () => {
									if (drag?.over !== null && drag?.over !== void 0) commitDrag(drag, drag.over);
									else setDrag(null);
									dropCommitted.current = false;
								}
							},
							home,
							t
						}, node.id);
					})]
				}), (0, react_jsx_runtime.jsx)("span", { className: WorkspaceBrowser_module_css_default.fade })]
			});
		}
		/** Flat search body: local metadata matches plus the current Host result page. */
		function SearchResults({ useSessions, useSessionStatus, open, onUnarchive, workspaces, archivedSessionIds, archivedFilter, query, remote, resultLimit, usePanelInfo, useSessionAccess, t }) {
			const panelActive = usePanelInfo((info) => info.activePanelId !== null);
			const list = useSessions((s) => s);
			const statuses = useSessionStatus((s) => s);
			const currentRemote = remote.query === query ? remote : {
				query,
				status: "loading",
				items: [],
				hasMore: false
			};
			const results = (0, react.useMemo)(() => deriveSearchResults(list, workspaces, query, archivedSessionIds, archivedFilter, statuses, currentRemote, resultLimit), [
				list,
				workspaces,
				query,
				archivedSessionIds,
				archivedFilter,
				statuses,
				currentRemote,
				resultLimit
			]);
			const pending = currentRemote.status === "loading";
			const currentId = panelActive ? void 0 : Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
			return (0, react_jsx_runtime.jsxs)("div", {
				className: clsx(WorkspaceBrowser_module_css_default.treeBody, WorkspaceBrowser_module_css_default.wide),
				children: [(0, react_jsx_runtime.jsxs)("div", {
					className: WorkspaceBrowser_module_css_default.list,
					children: [
						(0, react_jsx_runtime.jsx)("div", {
							className: WorkspaceBrowser_module_css_default.searchTree,
							role: "tree",
							"aria-label": t("search.results.aria"),
							children: results.items.map((result) => (0, react_jsx_runtime.jsx)(SearchResultItem, {
								result,
								currentId,
								onOpen: open,
								onUnarchive,
								useSessionAccess,
								t
							}, result.id))
						}),
						pending && (0, react_jsx_runtime.jsx)("div", {
							role: "status",
							"aria-label": t("search.pending"),
							children: (results.items.length === 0 ? [0, 1] : [0]).map((i) => (0, react_jsx_runtime.jsxs)("div", {
								className: WorkspaceBrowser_module_css_default.skeletonRow,
								"aria-hidden": "true",
								children: [(0, react_jsx_runtime.jsx)("span", { className: WorkspaceBrowser_module_css_default.skeletonDot }), (0, react_jsx_runtime.jsxs)("span", {
									className: WorkspaceBrowser_module_css_default.skeletonBars,
									children: [(0, react_jsx_runtime.jsx)("span", { className: WorkspaceBrowser_module_css_default.skeletonBar }), (0, react_jsx_runtime.jsx)("span", { className: clsx(WorkspaceBrowser_module_css_default.skeletonBar, WorkspaceBrowser_module_css_default.skeletonBarWide) })]
								})]
							}, i))
						}),
						!pending && results.items.length === 0 && (0, react_jsx_runtime.jsx)("div", {
							className: WorkspaceBrowser_module_css_default.empty,
							children: t("search.noMatches")
						}),
						results.hasMore && (0, react_jsx_runtime.jsx)("div", {
							className: WorkspaceBrowser_module_css_default.searchStatus,
							children: t("search.hasMore", { n: resultLimit })
						})
					]
				}), (0, react_jsx_runtime.jsx)("span", { className: WorkspaceBrowser_module_css_default.fade })]
			});
		}
		/**
		* Render the browsing region.
		* @param props - composed slot props (shell owner share + store + injected actions).
		* @returns the region element tree.
		*/
		function WorkspaceBrowser({ wide, usePanelInfo, expandSidebar, useSessions, useSessionStatus, useRemoteAccess, useSessionAccess, useWorkspaceAccess, useWorkspaces, useStore, actions, startSession, open, requestSessionRename, notifyArchivedNotOpenable, renameWorkspace, useWorkspaceActionRequest, settleWorkspaceAction, deleteWorkspace, insertWorkspaceBefore, unarchiveSession, createWorkspace, searchSessions, searchResultLimit, useDirectoryFlow, useHostInfo, useShortcuts, useWorkspaceShortcuts, requestSearch, requestAddWorkspace, closeAddWorkspace, setDirectoryBusy, renderSlot, openSessionMenu, openWorkspaceMenu, useContextMenuTarget, useContextMenu, t }) {
			const home = useHostInfo((info) => info.home);
			const shortcuts = useShortcuts((rows) => rows);
			const searchShortcut = shortcuts.find((row) => row.id === "session.search");
			const addShortcut = shortcuts.find((row) => row.id === "workspace.add");
			const shortcutState = useWorkspaceShortcuts((state) => state);
			const list = useSessions((state) => state);
			const storedWorkspaces = useWorkspaces((state) => state.items);
			const defaultWorkspaceName = t("workspace.defaultName");
			const workspaces = (0, react.useMemo)(() => storedWorkspaces.map((workspace) => ({
				...workspace,
				title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName)
			})), [storedWorkspaces, defaultWorkspaceName]);
			const workspacePhase = useWorkspaces((state) => state.phase);
			const workspaceStreamState = useWorkspaces((state) => state.state);
			const archivedSessionIds = useWorkspaces((state) => state.archivedSessionIds);
			const pinnedSessionIds = useWorkspaces((state) => state.pinnedSessionIds);
			const directoryFlowAvailable = useDirectoryFlow((occupied) => occupied);
			const groupBy = useStore((s) => s.groupBy);
			const orderBy = useStore((s) => s.orderBy);
			const archivedFilter = useStore((s) => s.archivedFilter ?? "default");
			const groupExpansion = useStore((s) => s.groupExpansion);
			const sessionOrderByAccount = useStore((s) => s.sessionOrderByAccount);
			const guardedOpen = (sessionId) => {
				if (archivedSessionIds.includes(sessionId)) {
					notifyArchivedNotOpenable();
					return;
				}
				open(sessionId);
			};
			const leaveArchivedOnly = () => {
				actions.setArchivedFilter("default");
			};
			const workspaceReady = workspacePhase === "ready" && workspaceStreamState !== "loading";
			const mainSessionId = Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
			const currentBlank = mainSessionId !== void 0 && list.byId[mainSessionId]?.blank === true ? mainSessionId : void 0;
			const ungroupedMemberIds = (0, react.useMemo)(() => {
				const accounted = new Set(workspaces.flatMap((workspace) => workspace.sessionIds));
				return list.ids.filter((id) => list.byId[id] !== void 0 && !accounted.has(id));
			}, [list, workspaces]);
			const orderState = (0, react.useMemo)(() => ({
				pinnedSessionIds,
				archivedSessionIds
			}), [archivedSessionIds, pinnedSessionIds]);
			const rowState = (0, react.useMemo)(() => ({
				...orderState,
				archivedFilter,
				orderBy
			}), [orderState, archivedFilter, orderBy]);
			const flatMemberIds = (0, react.useMemo)(() => sessionMemberIds(list), [list]);
			const orderedWorkspaces = (0, react.useMemo)(() => workspaces.map((workspace) => {
				const memberIds = workspace.sessionIds;
				const baseOrder = orderBy === "updated" ? orderByRecency(memberIds, list.byId) : reconcileManualOrder(memberIds, sessionOrderByAccount[workspace.workspaceId], list.byId, orderState);
				return {
					...workspace,
					sessionIds: pinCurrentBlank(baseOrder, currentBlank !== void 0 && memberIds.includes(currentBlank) ? currentBlank : void 0)
				};
			}), [
				currentBlank,
				list.byId,
				orderBy,
				orderState,
				sessionOrderByAccount,
				workspaces
			]);
			const orderedUngroupedSessionIds = (0, react.useMemo)(() => {
				return pinCurrentBlank(orderBy === "updated" ? orderByRecency(ungroupedMemberIds, list.byId) : reconcileManualOrder(ungroupedMemberIds, sessionOrderByAccount[""], list.byId, orderState), currentBlank !== void 0 && ungroupedMemberIds.includes(currentBlank) ? currentBlank : void 0);
			}, [
				currentBlank,
				list.byId,
				orderBy,
				orderState,
				sessionOrderByAccount,
				ungroupedMemberIds
			]);
			const orderedFlatSessionIds = (0, react.useMemo)(() => {
				return pinCurrentBlank(orderBy === "updated" ? orderByRecency(flatMemberIds, list.byId) : reconcileManualOrder(flatMemberIds, sessionOrderByAccount[FLAT_SESSION_ORDER_KEY], list.byId, orderState), currentBlank !== void 0 && flatMemberIds.includes(currentBlank) ? currentBlank : void 0);
			}, [
				currentBlank,
				flatMemberIds,
				list.byId,
				orderBy,
				orderState,
				sessionOrderByAccount
			]);
			const activeSessionOrders = (0, react.useMemo)(() => Object.fromEntries([
				...orderedWorkspaces.map((workspace) => [workspace.workspaceId, workspace.sessionIds]),
				["", orderedUngroupedSessionIds],
				[FLAT_SESSION_ORDER_KEY, orderedFlatSessionIds]
			]), [
				orderedFlatSessionIds,
				orderedUngroupedSessionIds,
				orderedWorkspaces
			]);
			(0, react.useEffect)(() => {
				if (workspacePhase !== "ready") return;
				actions.retainAccountKeys([
					"",
					FLAT_SESSION_ORDER_KEY,
					...workspaces.map((workspace) => workspace.workspaceId)
				]);
			}, [
				actions.retainAccountKeys,
				workspacePhase,
				workspaces
			]);
			(0, react.useEffect)(() => {
				if (list.phase !== "ready" || workspaceReady || orderBy !== "manual" || currentBlank === void 0) return;
				const changed = {};
				for (const [key, ids] of Object.entries(activeSessionOrders)) {
					if (key !== "__flat_session_order__" && workspacePhase !== "ready") continue;
					const saved = sessionOrderByAccount[key] ?? [];
					if (ids[0] !== currentBlank || saved[0] === currentBlank) continue;
					changed[key] = [currentBlank, ...saved.filter((id) => id !== currentBlank)];
				}
				if (Object.keys(changed).length > 0) actions.syncSessionOrders(changed);
			}, [
				actions.syncSessionOrders,
				activeSessionOrders,
				currentBlank,
				list.phase,
				orderBy,
				sessionOrderByAccount,
				workspacePhase,
				workspaceReady
			]);
			(0, react.useEffect)(() => {
				if (list.phase !== "ready" || !workspaceReady || orderBy !== "manual" || currentBlank === void 0) return;
				if (Object.entries(activeSessionOrders).some(([key, ids]) => ids[0] === currentBlank && sessionOrderByAccount[key]?.[0] !== currentBlank)) actions.syncSessionOrders(activeSessionOrders);
			}, [
				actions.syncSessionOrders,
				activeSessionOrders,
				currentBlank,
				list.phase,
				orderBy,
				sessionOrderByAccount,
				workspaceReady
			]);
			const saveSessionOrder = (accountKey, order) => {
				actions.setSessionOrder(accountKey, order, activeSessionOrders);
			};
			const [query, setQuery] = (0, react.useState)("");
			const [searchExpanded, setSearchExpanded] = (0, react.useState)(false);
			const [searchSpacingMotionEnabled, setSearchSpacingMotionEnabled] = (0, react.useState)(false);
			const [searchOnExpand, setSearchOnExpand] = (0, react.useState)(false);
			const [lastSearchRequest, setLastSearchRequest] = (0, react.useState)(0);
			if (lastSearchRequest !== shortcutState.searchRequest) {
				setLastSearchRequest(shortcutState.searchRequest);
				if (shortcutState.searchRequest !== 0) {
					setSearchExpanded(true);
					setSearchSpacingMotionEnabled(wide);
					if (!wide) setSearchOnExpand(true);
				}
			}
			if (!wide && searchSpacingMotionEnabled) setSearchSpacingMotionEnabled(false);
			const changeSearchExpanded = (expanded) => {
				setSearchSpacingMotionEnabled(wide);
				setSearchExpanded(expanded);
			};
			const [revealSessionId, setRevealSessionId] = (0, react.useState)(void 0);
			const normalizedQuery = sanitizeSearchQuery(query).trim();
			const [remoteSearch, setRemoteSearch] = (0, react.useState)({
				query: "",
				status: "idle",
				items: [],
				hasMore: false
			});
			const searchRoot = (0, react.useRef)(null);
			const searchInput = (0, react.useRef)(null);
			const wsPickerOpen = shortcutState.addRequested;
			const wsPlusRef = (0, react.useRef)(null);
			const workspaceActionRequest = useWorkspaceActionRequest((value) => value);
			const openSearchResult = (sessionId) => {
				if (archivedSessionIds.includes(sessionId)) {
					notifyArchivedNotOpenable();
					return;
				}
				setRevealSessionId(sessionId);
				setQuery("");
				changeSearchExpanded(false);
				open(sessionId);
			};
			const acknowledgeSessionReveal = (sessionId) => {
				setRevealSessionId((current) => current === sessionId ? void 0 : current);
			};
			(0, react.useEffect)(() => {
				if (normalizedQuery !== "") setRevealSessionId(void 0);
			}, [normalizedQuery]);
			(0, react.useEffect)(() => {
				if (wide && searchOnExpand) {
					const timer = window.setTimeout(() => {
						searchInput.current?.focus({ preventScroll: true });
						setSearchOnExpand(false);
					}, EXPAND_SLIDE_MS);
					return () => {
						window.clearTimeout(timer);
					};
				}
			}, [wide, searchOnExpand]);
			(0, react.useEffect)(() => {
				if (shortcutState.searchRequest === 0) return;
				closeAddWorkspace();
				if (!wide || searchInput.current?.closest("[inert]")) {
					setSearchOnExpand(true);
					expandSidebar();
				} else searchInput.current?.focus({ preventScroll: true });
			}, [shortcutState.searchRequest]);
			(0, react.useEffect)(() => {
				if (!wide || !searchExpanded || searchOnExpand) return;
				searchInput.current?.focus({ preventScroll: true });
			}, [
				wide,
				searchExpanded,
				searchOnExpand
			]);
			(0, react.useEffect)(() => {
				if (!wide || !searchExpanded || searchOnExpand) return;
				const onClick = (event) => {
					if (!(event.target instanceof Node) || searchRoot.current?.contains(event.target) === true) return;
					searchInput.current?.blur();
					if (normalizedQuery !== "") return;
					changeSearchExpanded(false);
				};
				document.addEventListener("click", onClick);
				return () => {
					document.removeEventListener("click", onClick);
				};
			}, [
				normalizedQuery,
				wide,
				searchExpanded,
				searchOnExpand
			]);
			(0, react.useEffect)(() => {
				if (normalizedQuery === "") {
					setRemoteSearch({
						query: "",
						status: "idle",
						items: [],
						hasMore: false
					});
					return;
				}
				const controller = new AbortController();
				setRemoteSearch({
					query: normalizedQuery,
					status: "loading",
					items: [],
					hasMore: false
				});
				const timer = window.setTimeout(() => {
					searchSessions(normalizedQuery, controller.signal).then((result) => {
						if (controller.signal.aborted) return;
						setRemoteSearch({
							query: normalizedQuery,
							status: "ready",
							items: result.items,
							hasMore: result.hasMore
						});
					}).catch(() => {
						if (controller.signal.aborted) return;
						setRemoteSearch({
							query: normalizedQuery,
							status: "error",
							items: [],
							hasMore: false
						});
					});
				}, SEARCH_DEBOUNCE_MS);
				return () => {
					window.clearTimeout(timer);
					controller.abort();
				};
			}, [normalizedQuery, searchSessions]);
			const onSessionUnarchive = (sessionId) => {
				unarchiveSession(sessionId).catch((reason) => {
					console.warn("session unarchive rejected:", reason);
				});
			};
			return (0, react_jsx_runtime.jsxs)("div", {
				className: clsx(WorkspaceBrowser_module_css_default.root, !wide && WorkspaceBrowser_module_css_default.rail),
				children: [
					(0, react_jsx_runtime.jsxs)("div", {
						className: clsx(WorkspaceBrowser_module_css_default.sectionHeader, wide && searchSpacingMotionEnabled && WorkspaceBrowser_module_css_default.searchSpacingMotion),
						children: [
							wide && (0, react_jsx_runtime.jsx)("span", {
								className: clsx(WorkspaceBrowser_module_css_default.sectionLabel, WorkspaceBrowser_module_css_default.wide, searchExpanded && WorkspaceBrowser_module_css_default.sectionLabelHidden),
								children: groupBy === "flat" ? t("section.sessions") : t("section.workspaces")
							}),
							wide && (0, react_jsx_runtime.jsx)("div", {
								className: clsx(WorkspaceBrowser_module_css_default.searchSlot, searchExpanded && WorkspaceBrowser_module_css_default.searchSlotExpanded),
								children: (0, react_jsx_runtime.jsxs)("div", {
									ref: searchRoot,
									className: clsx(WorkspaceBrowser_module_css_default.search, searchExpanded && WorkspaceBrowser_module_css_default.searchExpanded),
									onClick: () => {
										closeAddWorkspace();
										changeSearchExpanded(true);
										searchInput.current?.focus();
									},
									children: [
										(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
											label: t("search"),
											shortcutKeys: searchShortcut?.keys,
											side: "bottom",
											delayMs: 500,
											disabled: searchExpanded,
											portal: true,
											children: (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: WorkspaceBrowser_module_css_default.searchButton,
												"aria-label": t("search.sessions.aria"),
												"aria-keyshortcuts": searchShortcut?.aria,
												"aria-expanded": searchExpanded,
												onClick: () => {
													requestSearch();
												},
												children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSearchOutlineRegular, { size: searchExpanded ? 11 : 14 })
											})
										}),
										(0, react_jsx_runtime.jsx)("input", {
											ref: searchInput,
											className: WorkspaceBrowser_module_css_default.searchInput,
											type: "text",
											placeholder: t("search.placeholder"),
											maxLength: SEARCH_QUERY_MAX_CODE_UNITS,
											value: query,
											tabIndex: searchExpanded ? 0 : -1,
											onChange: (e) => {
												setQuery(sanitizeSearchQuery(e.target.value));
											},
											onKeyDown: (e) => {
												if (e.key !== "Escape") return;
												setQuery("");
												changeSearchExpanded(false);
											}
										}),
										searchExpanded && (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: WorkspaceBrowser_module_css_default.clearButton,
											"aria-label": t("search.clear"),
											onClick: (e) => {
												e.stopPropagation();
												setQuery("");
												changeSearchExpanded(false);
											},
											children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCloseFillRegular, {})
										})
									]
								})
							}),
							(0, react_jsx_runtime.jsxs)("div", {
								className: clsx(WorkspaceBrowser_module_css_default.headerActions, wide && searchExpanded && WorkspaceBrowser_module_css_default.headerActionsHidden),
								children: [wide && (0, react_jsx_runtime.jsx)(ViewOptionsMenu, {
									groupBy,
									orderBy,
									archivedFilter,
									onGroupPick: actions.setGroupBy,
									onOrderPick: (mode) => {
										actions.setOrderBy(mode, activeSessionOrders);
									},
									onArchivedFilterPick: actions.setArchivedFilter,
									t
								}), directoryFlowAvailable && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
									label: t("workspace.add"),
									shortcutKeys: addShortcut?.keys,
									side: "bottom",
									delayMs: 500,
									portal: true,
									children: (0, react_jsx_runtime.jsx)("button", {
										ref: wsPlusRef,
										type: "button",
										className: WorkspaceBrowser_module_css_default.iconButton,
										"aria-label": t("workspace.add"),
										"aria-keyshortcuts": addShortcut?.aria,
										onClick: () => {
											requestAddWorkspace();
										},
										children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconProjectAddOutlineRegular, { size: wide ? 16 : 18 })
									})
								})]
							}),
							(0, react_jsx_runtime.jsx)(WorkspacePickFlow, {
								t,
								open: wsPickerOpen,
								anchorRef: wsPlusRef,
								useWorkspaces,
								createWorkspace,
								useDirectoryFlow,
								renderDirectoryFlow: (owner) => renderSlot("sidebar.workspaces.directoryFlow", owner),
								addOnly: true,
								onBusyChange: setDirectoryBusy,
								side: "right",
								onPick: (workspaceId) => {
									closeAddWorkspace();
									startSession(workspaceId, { clearPreviousDraft: false });
								},
								onClose: () => {
									closeAddWorkspace();
								}
							})
						]
					}),
					!wide && (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.search,
						children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
							label: t("search"),
							shortcutKeys: searchShortcut?.keys,
							portal: true,
							children: (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: WorkspaceBrowser_module_css_default.searchButton,
								"aria-label": t("search.sessions.aria"),
								"aria-keyshortcuts": searchShortcut?.aria,
								onClick: () => {
									requestSearch();
								},
								children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSearchOutlineRegular, { size: 18 })
							})
						})
					}),
					(0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.listArea,
						children: wide && (normalizedQuery !== "" ? (0, react_jsx_runtime.jsx)(SearchResults, {
							usePanelInfo,
							useSessionAccess,
							useSessions,
							useSessionStatus,
							open: openSearchResult,
							onUnarchive: onSessionUnarchive,
							workspaces,
							archivedSessionIds,
							archivedFilter,
							query: normalizedQuery,
							remote: remoteSearch,
							resultLimit: searchResultLimit,
							t
						}) : groupBy === "flat" ? (0, react_jsx_runtime.jsx)(FlatList, {
							useSessionAccess,
							usePanelInfo,
							list,
							sessionIds: orderedFlatSessionIds,
							rowState,
							onLeaveArchivedOnly: leaveArchivedOnly,
							workspaceReady,
							animationResetKey: `${groupBy}/${orderBy}/${archivedFilter}`,
							useSessionStatus,
							open: guardedOpen,
							onSessionRenameRequest: requestSessionRename,
							renderSlot,
							openSessionMenu,
							useContextMenu,
							useContextMenuTarget,
							setSessionOrder: saveSessionOrder,
							revealSessionId,
							onSessionRevealed: acknowledgeSessionReveal,
							home,
							t
						}) : (0, react_jsx_runtime.jsx)(SessionTree, {
							useRemoteAccess,
							useSessionAccess,
							useWorkspaceAccess,
							usePanelInfo,
							list,
							shortcuts,
							useSessionStatus,
							onSessionRenameRequest: requestSessionRename,
							renderSlot,
							openSessionMenu,
							useContextMenu,
							openWorkspaceMenu,
							useContextMenuTarget,
							workspaces: orderedWorkspaces,
							ungroupedSessionIds: orderedUngroupedSessionIds,
							workspaceReady,
							nestWorkspaces: groupBy === "workspace-tree",
							animationResetKey: `${groupBy}/${orderBy}/${archivedFilter}`,
							groupExpansion,
							setGroupExpanded: actions.setGroupExpanded,
							setSessionOrder: saveSessionOrder,
							rowState,
							onLeaveArchivedOnly: leaveArchivedOnly,
							startSession,
							open: guardedOpen,
							insertWorkspaceBefore,
							revealSessionId,
							onSessionRevealed: acknowledgeSessionReveal,
							home,
							t
						}))
					}),
					workspaceActionRequest !== null && (0, react_jsx_runtime.jsx)(WorkspaceDialogs, {
						request: workspaceActionRequest,
						workspaces,
						renameWorkspace,
						deleteWorkspace,
						settleWorkspaceAction,
						t
					}, `${workspaceActionRequest.action}/${workspaceActionRequest.workspaceId}`)
				]
			});
		}
		//#endregion
		//#region lib/types/client/session-actions/ArchiveSession.js
		/** Archive hover button and confirmation for stopping the Session’s running work. */
		/**
		* Hover button (order 100): archive, or restore an archived row. Absent while the Session's access
		* snapshot excludes that toggle.
		* @param props - owner share, the access Hook, and the archive share.
		* @returns the button, or nothing when the caller may not toggle this Session's archival.
		*/
		function ArchiveSessionRowButton({ sessionId, useArchived, useSessionAccess, archiveSession, unarchiveSession, t }) {
			const archived = useArchived((set) => set.has(sessionId));
			if (!useSessionAccess(sessionId, archived ? "workspace/unarchiveSession" : "workspace/archiveSession")) return null;
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: t(archived ? "actions.unarchive" : "actions.archive"),
				side: "bottom",
				align: "end",
				delayMs: 500,
				portal: true,
				children: (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: Rows_module_css_default.iconButton,
					"aria-label": t(archived ? "menu.unarchiveSession" : "menu.archiveSession"),
					onClick: () => {
						(archived ? unarchiveSession : archiveSession)(sessionId);
					},
					children: archived ? (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUnarchiveOutlineRegular, { size: 14 }) : (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 14 })
				})
			});
		}
		/**
		* The `shell.overlay` entry: nothing while no confirmation is pending,
		* otherwise one dialog per request (keyed by the Session). Confirming asks
		* the Host to stop the listed work and archive; cancelling leaves the
		* Session running and visible.
		* @param props - the request hook, its settlement, the stop-and-archive hop, and the locale seat.
		* @returns the open dialog, or null.
		*/
		function SessionArchiveConfirmDialog({ useArchiveRequest, settleSessionArchive, stopAndArchiveSession, t }) {
			const request = useArchiveRequest((pending) => pending);
			if (request === null) return null;
			return (0, react_jsx_runtime.jsx)(ArchiveConfirmForm, {
				request,
				stopAndArchiveSession,
				onSettle: settleSessionArchive,
				t
			}, request.sessionId);
		}
		/** One request's dialog: in-flight and error state die with it. */
		function ArchiveConfirmForm({ request, stopAndArchiveSession, onSettle, t }) {
			const [archiving, setArchiving] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const close = () => {
				if (archiving) return;
				onSettle();
			};
			const confirm = () => {
				setArchiving(true);
				setError(null);
				stopAndArchiveSession(request.sessionId).then(() => {
					setArchiving(false);
					onSettle();
				}).catch((reason) => {
					setArchiving(false);
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				onClose: close,
				closeLabel: t("close"),
				title: t("archive.confirm.title"),
				description: t("archive.confirm.desc", { title: request.displayTitle }),
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: archiving,
					onClick: close,
					children: t("cancel")
				}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					className: WorkspaceBrowser_module_css_default.deleteAction,
					disabled: archiving,
					onClick: confirm,
					children: t("archive.confirm.action")
				})] }),
				children: [
					(0, react_jsx_runtime.jsx)("ul", {
						className: WorkspaceBrowser_module_css_default.archiveActivity,
						"aria-label": t("archive.confirm.activity"),
						children: request.activity.map((entry, index) => (0, react_jsx_runtime.jsx)("li", { children: activityLine(entry, t) }, `${entry.kind}-${String(index)}`))
					}),
					archiving && (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.deleteStatus,
						role: "status",
						children: t("archive.confirm.pending")
					}),
					error !== null && (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.renameError,
						role: "alert",
						children: error
					})
				]
			});
		}
		/**
		* One family's line: its count and the items' labels (ids when a family
		* carries no label). A family this dictionary does not know — a provider
		* merged into the kind map — falls through to the generic line.
		*/
		function activityLine(entry, t) {
			const items = entry.items ?? [];
			const n = items.length;
			const names = items.map((item) => item.label ?? item.id).join(t("archive.confirm.listSeparator"));
			const plural = n === 1 ? "one" : "other";
			switch (entry.kind) {
				case "turn": return t("archive.confirm.turn");
				case "subagent": return t(`archive.confirm.subagents.${plural}`, {
					n,
					names
				});
				case "job": return t(`archive.confirm.jobs.${plural}`, {
					n,
					names
				});
				case "schedule": return t(`archive.confirm.schedules.${plural}`, {
					n,
					names
				});
				default: return t(`archive.confirm.other.${plural}`, {
					kind: entry.kind,
					n
				});
			}
		}
		//#endregion
		//#region lib/types/client/session-actions/derived.js
		/**
		* Project one observable into another, recomputing only when the source
		* snapshot changes identity, so consumers that select from the projection
		* (a Set lookup per row) never rebuild it per read.
		* @param source - the observable to project.
		* @param project - pure projection of one source snapshot.
		* @returns the projected observable, subscribing through the source.
		*/
		function derive(source, project) {
			let seen;
			let value;
			return {
				getSnapshot: () => {
					const snapshot = source.getSnapshot();
					if (value === void 0 || snapshot !== seen) {
						seen = snapshot;
						value = project(snapshot);
					}
					return value;
				},
				subscribe: (listener) => source.subscribe(listener)
			};
		}
		//#endregion
		//#region lib/types/client/session-actions/context-menus.js
		/**
		* Register built-in actions while retaining the legacy Slot for external components.
		* @param ctx - workspace plugin context owning menus, access, membership, and locale.
		* @param actions - shared row and dialog callbacks; execution always uses the captured Session.
		*/
		function registerSessionMenus(ctx, actions) {
			const t = ctx.locale.bind("workspace");
			const register = (id, order, endpoints, resolve) => {
				ctx.effect(() => ctx.contextMenus.register({
					id: `session.${id}`,
					target: "session",
					order,
					observe: ({ sessionId }) => [
						ctx.workspaces.list,
						ctx.locale,
						...endpoints.map((action) => ctx.remoteAccess.source("session", sessionId, action))
					],
					resolve
				}), `ui-workspace: ${id} menu`);
			};
			const allowed = (target, action) => ctx.remoteAccess.source("session", target.sessionId, action).getSnapshot();
			const archived = (target) => ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(target.sessionId);
			register("pin", 100, ["workspace/pinSession", "workspace/unpinSession"], (target) => {
				const pinned = ctx.workspaces.list.getSnapshot().pinnedSessionIds.includes(target.sessionId);
				if (archived(target) || !allowed(target, pinned ? "workspace/unpinSession" : "workspace/pinSession")) return [];
				return [{
					id: "pin",
					label: t(pinned ? "menu.unpinSession" : "menu.pinSession"),
					icon: { key: pinned ? "workspace.unpin" : "workspace.pin" },
					run: () => {
						(pinned ? actions.unpinSession : actions.pinSession)(target.sessionId);
					}
				}];
			});
			register("rename", 200, ["session/rename"], (target) => allowed(target, "session/rename") ? [{
				id: "rename",
				label: t("rename"),
				icon: { key: "workspace.rename" },
				commandId: "session.rename",
				run: () => {
					actions.requestSessionRename(target.sessionId, target.displayTitle);
				}
			}] : []);
			register("fork", 300, ["session/fork"], (target) => allowed(target, "session/fork") ? [{
				id: "fork",
				label: t("menu.fork"),
				icon: { key: "workspace.fork" },
				commandId: "session.fork",
				run: () => {
					actions.forkSession(target.sessionId);
				}
			}] : []);
			register("id", 450, [], (target) => [{
				id: "copy",
				label: t("menu.sessionId"),
				icon: { key: "workspace.copy" },
				separatorBefore: true,
				run: () => actions.copySessionId(target.sessionId)
			}]);
			register("archive", 600, ["workspace/archiveSession", "workspace/unarchiveSession"], (target) => {
				const restoring = archived(target);
				if (!allowed(target, restoring ? "workspace/unarchiveSession" : "workspace/archiveSession")) return [];
				return [{
					id: "archive",
					label: t(restoring ? "menu.unarchiveSession" : "menu.archiveSession"),
					icon: { key: restoring ? "workspace.unarchive" : "workspace.archive" },
					separatorBefore: true,
					afterContent: true,
					...restoring ? {} : { commandId: "session.archive" },
					run: () => {
						(restoring ? actions.unarchiveSession : actions.archiveSession)(target.sessionId);
					}
				}];
			});
		}
		//#endregion
		//#region lib/types/client/session-actions/PinSession.js
		/** Session pin hover button over the workspace owner’s shared callbacks. */
		/** The row's pin and archive membership, one Set lookup each, and whether its access allows the toggle. */
		function usePinState({ sessionId, usePinned, useArchived, useSessionAccess }) {
			const pinned = usePinned((set) => set.has(sessionId));
			return {
				pinned,
				archived: useArchived((archived) => archived.has(sessionId)),
				allowed: useSessionAccess(sessionId, pinned ? "workspace/unpinSession" : "workspace/pinSession")
			};
		}
		/**
		* Hover button (order 200), also visible without hover when pinned; absent on
		* archived rows and while the Session's access snapshot excludes that toggle.
		* Tooltip forwards the class to the button. Keep that button directly inside
		* the display-contents slot anchor so hoverless rows can retain the Unpin action.
		* @param props - owner share, the access Hook, and the pin share.
		* @returns the button, or null for an archived or refused Session.
		*/
		function PinSessionRowButton(props) {
			const { sessionId, pinSession, unpinSession, t } = props;
			const { pinned, archived, allowed } = usePinState(props);
			if (archived || !allowed) return null;
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: t(pinned ? "actions.unpin" : "actions.pin"),
				side: "bottom",
				align: "end",
				delayMs: 500,
				portal: true,
				children: (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: clsx(Rows_module_css_default.iconButton, pinned && Rows_module_css_default.pinnedAction),
					"aria-label": t(pinned ? "menu.unpinSession" : "menu.pinSession"),
					onClick: () => {
						(pinned ? unpinSession : pinSession)(sessionId);
					},
					children: pinned ? (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinFillRegular, { size: 14 }) : (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinOutlineRegular, { size: 14 })
				})
			});
		}
		//#endregion
		//#region lib/types/client/session-actions/RenameSession.js
		/** Rename dialog shared by Session menus, shortcuts, and title double-clicks. */
		/**
		* The `shell.overlay` entry: nothing while no rename is requested, otherwise
		* one dialog per request (keyed by the Session, so a new request starts a
		* fresh draft). Sessions have no client-side name-conflict rule (the host
		* normalizes), and unlike Workspace rename an unchanged title is NOT
		* blocked. An unnamed Session starts with an empty draft and requires a name.
		* @param props - the request hook, its settlement, the rename hop, and the locale seat.
		* @returns the open dialog, or null.
		*/
		function SessionRenameDialog({ useRenameRequest, settleSessionRename, renameSession, t }) {
			const request = useRenameRequest((pending) => pending);
			if (request === null) return null;
			return (0, react_jsx_runtime.jsx)(RenameForm, {
				request,
				renameSession,
				onSettle: settleSessionRename,
				t
			}, request.sessionId);
		}
		/** One request's dialog: the draft seeds from the request on mount; in-flight and error state die with it. */
		function RenameForm({ request, renameSession, onSettle, t }) {
			const [draft, setDraft] = (0, react.useState)(request.currentTitle);
			const [renaming, setRenaming] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const composingRef = (0, react.useRef)(false);
			const trimmed = draft.trim();
			const blocked = renaming || trimmed === "";
			const close = () => {
				if (renaming) return;
				onSettle();
			};
			const confirm = () => {
				if (blocked) return;
				setRenaming(true);
				setError(null);
				renameSession(request.sessionId, trimmed).then(() => {
					setRenaming(false);
					onSettle();
				}).catch((reason) => {
					setRenaming(false);
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				onClose: close,
				closeLabel: t("close"),
				title: t("rename.session.title"),
				footer: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: renaming,
					onClick: close,
					children: t("cancel")
				}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					disabled: blocked,
					onClick: confirm,
					children: t("rename")
				})] }),
				children: [(0, react_jsx_runtime.jsx)("input", {
					className: WorkspaceBrowser_module_css_default.renameInput,
					value: draft,
					"aria-label": t("field.sessionName"),
					"data-modal-autofocus": true,
					disabled: renaming,
					onFocus: (e) => {
						e.target.select();
					},
					onChange: (e) => {
						setDraft(e.target.value);
						setError(null);
					},
					onCompositionStart: () => {
						composingRef.current = true;
					},
					onCompositionEnd: () => {
						composingRef.current = false;
					},
					onKeyDown: (e) => {
						if (e.key === "Enter" && !composingRef.current) {
							e.preventDefault();
							confirm();
						}
					}
				}), error !== null && (0, react_jsx_runtime.jsx)("div", {
					className: WorkspaceBrowser_module_css_default.renameError,
					role: "alert",
					children: error
				})]
			});
		}
		//#endregion
		//#region lib/types/client/session-actions/RowActionToast.js
		/**
		* Dispatch the current notice without interpreting its business payload.
		* @param props - Current notice, dismissal, and the declared keyed renderer.
		* @returns The selected notice presentation, or nothing.
		*/
		function RowActionToast({ useToast, dismissToast, renderSlot }) {
			const notice = useToast((current) => current);
			if (notice === null) return null;
			return renderSlot("workspace.toast", {
				...notice,
				dismissToast
			}, { entryKey: notice.kind });
		}
		//#endregion
		//#region lib/types/client/toast/Toast.js
		/** One presentation Factory and the adapters for keyed Workspace notices. */
		/**
		* Render one notice using the shared Factory.
		* @param props - Keyed payload, injected display mapping, locale, and Factory renderer.
		* @returns The shared Toast occurrence.
		*/
		function ToastEntry(props) {
			const { dismissToast, display, t, renderFactorySlot, seq } = props;
			return renderFactorySlot("workspace.toast.content", {
				...display(props, t, dismissToast),
				seq,
				onDone: dismissToast
			});
		}
		/**
		* Keep the archive filter action reactive without subscribing unrelated notices.
		* @param props - Archive notice, display mapping, and the existing viewing store.
		* @returns The shared Toast occurrence with its current actions.
		*/
		function ArchiveToastEntry(props) {
			const { dismissToast, display, filterAction, useStore, t, renderFactorySlot, seq } = props;
			const archivedVisible = useStore((state) => (state.archivedFilter ?? "default") !== "default");
			const fields = display(props, t, dismissToast);
			return renderFactorySlot("workspace.toast.content", {
				...fields,
				actions: [...fields.actions ?? [], ...archivedVisible ? [] : [filterAction(t, dismissToast)]],
				seq,
				onDone: dismissToast
			});
		}
		/**
		* Present plain display data with the shared primitive's timing and portal.
		* @param props - Localized display fields, display identity, and dismissal.
		* @returns One Toast, remounted only for a new display identity.
		*/
		function WorkspaceToast({ seq, text, tone, holdMs, actions, onDone }) {
			return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
				text,
				onDone,
				...tone === "success" ? { tone: "success" } : {},
				...tone === "warning" ? { icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}) } : {},
				...holdMs === void 0 ? {} : { holdMs },
				...actions === void 0 ? {} : { actions }
			}, seq);
		}
		//#endregion
		//#region lib/types/client/toast/register.js
		/** Register notice presentations with their business-owned display fields and actions.
		* @param ctx - Workspace plugin context.
		* @param viewStore - Viewing store, read only by archive notices.
		* @param actions - Archive and source-opening callbacks.
		*/
		function registerToasts(ctx, viewStore, actions) {
			const archiveFilterAction = (t, dismiss) => ({
				prefix: t("toast.archivedOr"),
				label: t("toast.archivedFilter"),
				onClick: () => {
					dismiss();
					actions.showArchived();
				}
			});
			ctx.slots.registerFactory({
				name: "workspace.toast.content",
				scope: "root"
			}, WorkspaceToast);
			ctx.slots.inject("workspace.toast", function* () {
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "sessionIdCopied",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.sessionIdCopied"),
						tone: "success"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "sessionIdCopyFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.sessionIdCopyFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "pinFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.pinFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "unpinFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.unpinFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "archivedNotOpenable",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.archivedNotOpenable"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "defaultWorkspaceFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("defaultWorkspace.failed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "shortcutForkFailed",
					locale: "workspace",
					inject: () => ({ display: (notice, t) => ({
						text: t(notice.reason === "unavailable" ? "shortcut.noCompletedTurn" : "shortcut.forkFailed"),
						tone: "plain"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "createFailed",
					locale: "workspace",
					inject: () => ({ display: (notice, t) => ({
						text: t("toast.createFailed", { message: notice.message }),
						tone: "warning",
						holdMs: 6e3
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "forkRequiresOpen",
					locale: "workspace",
					inject: () => ({ display: (notice, t, dismiss) => ({
						text: t("toast.forkRequiresOpen"),
						tone: "warning",
						holdMs: 6e3,
						actions: [{
							label: t("toast.openForkSource"),
							onClick: () => {
								dismiss();
								actions.openForkSource(notice.sessionId);
							}
						}]
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "archived",
					locale: "workspace",
					store: viewStore,
					inject: () => ({
						display: (notice, t, dismiss) => ({
							text: t("toast.archived"),
							tone: "success",
							holdMs: 6e3,
							actions: [{
								label: t("toast.archivedUndo"),
								onClick: () => {
									dismiss();
									actions.undoArchive(notice.sessionId);
								}
							}]
						}),
						filterAction: archiveFilterAction
					})
				}, ArchiveToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "stoppedAndArchived",
					locale: "workspace",
					store: viewStore,
					inject: () => ({
						display: (notice, t, dismiss) => ({
							text: t("toast.stoppedAndArchived"),
							tone: "success",
							holdMs: 6e3,
							actions: [{
								label: t("toast.archivedUndo"),
								onClick: () => {
									dismiss();
									actions.undoArchive(notice.sessionId);
								}
							}]
						}),
						filterAction: archiveFilterAction
					})
				}, ArchiveToastEntry);
			});
		}
		//#endregion
		//#region lib/types/client/locales.js
		/**
		* `workspace` namespace dictionaries: the browsing region (section header,
		* search, tree rows, dialogs) and the pick/add flow. Runtime failure
		* messages (wire error strings) pass through untranslated by policy.
		*/
		/** Simplified Chinese dictionary (the key-set source of truth). */
		const zh = {
			"defaultWorkspace.failed": "无法创建默认工作区，请通过“选择工作区”选择文件夹",
			"draft.workspaceRequired": "请先选择工作区",
			"draft.initializationFailed": "暂时无法填入草稿，请稍后重试",
			"group.ungrouped": "未分组",
			"session.new": "新会话",
			"session.untitled": "未命名",
			"shortcut.noSession": "请先选择一个会话",
			"shortcut.noPicker": "目录选择器不可用",
			"shortcut.directoryBusy": "正在选择或添加工作区",
			"shortcut.noCompletedTurn": "当前会话没有已结束的轮次",
			"shortcut.forkFailed": "无法分叉会话，请重试",
			"section.workspaces": "工作区",
			"section.sessions": "会话",
			"viewOptions.label": "视图选项",
			"groupBy.label": "分组方式",
			"groupBy.workspace": "按工作区",
			"groupBy.workspaceTree": "按工作区树",
			"groupBy.flat": "单列表",
			"orderBy.label": "排序方式",
			"orderBy.manual": "手动排序",
			"orderBy.updated": "最近更新",
			"filterBy.label": "筛选会话",
			"viewOptions.hideArchived": "隐藏已归档",
			"viewOptions.showArchived": "全部对话（显示已归档）",
			"viewOptions.onlyArchived": "仅显示已归档",
			"sessions.expand": "展开其余 {n} 个会话",
			"sessions.collapse": "收起",
			"empty.none": "暂无会话",
			"empty.noneArchived": "暂无已归档会话",
			"empty.viewOthers": "查看其他会话",
			"empty.noMatches": "无匹配结果",
			"workspace.add": "添加工作区",
			"search.sessions.aria": "搜索会话",
			"search.placeholder": "搜索会话名称",
			"search.clear": "清除搜索",
			"search.results.aria": "搜索结果",
			"search.pending": "正在搜索会话历史…",
			"search.noMatches": "无匹配会话",
			"search.hasMore": "仅显示前 {n} 条结果，请缩小搜索范围。",
			"menu.addWorkspace": "添加工作区…",
			"picker.loading": "正在加载工作区…",
			"conflict.named": "已存在名为“{name}”的工作区。",
			"folderError.title": "无法打开文件夹",
			"folderError.retry": "重新选择",
			"rename": "重命名",
			"rename.workspace.title": "重命名工作区",
			"rename.session.title": "重命名会话",
			"field.workspaceName": "工作区名称",
			"field.sessionName": "会话名称",
			"delete.workspace": "删除工作区",
			"delete.desc": "将把“{name}”从工作区列表中移除。文件夹与会话记录会保留，其会话将显示在“未分组”下。",
			"delete.pending": "正在删除工作区…",
			"menu.fork": "分叉会话",
			"menu.archiveSession": "归档会话",
			"menu.unarchiveSession": "取消归档",
			"menu.pinSession": "置顶会话",
			"menu.unpinSession": "取消置顶",
			"menu.sessionId": "复制 Session ID",
			"toast.sessionIdCopied": "Session ID 已复制",
			"toast.sessionIdCopyFailed": "复制失败，请重试",
			"row.archived": "已归档",
			"row.pinned": "已置顶",
			"toast.archivedNotOpenable": "已归档对话暂时无法查看，请取消归档后查看",
			"toast.archived": "会话已归档，可",
			"toast.stoppedAndArchived": "已停止并归档，可",
			"archive.confirm.title": "停止并归档此会话？",
			"archive.confirm.desc": "“{title}”仍有正在进行的工作。归档会先停止这些工作；之后可在侧栏筛选“全部对话（显示已归档）”中恢复会话，被停止的工作不会自动继续。",
			"archive.confirm.activity": "将被停止的工作",
			"archive.confirm.turn": "进行中的回合",
			"archive.confirm.subagents.one": "{n} 个运行中的子智能体：{names}",
			"archive.confirm.subagents.other": "{n} 个运行中的子智能体：{names}",
			"archive.confirm.jobs.one": "{n} 个后台任务：{names}",
			"archive.confirm.jobs.other": "{n} 个后台任务：{names}",
			"archive.confirm.schedules.one": "{n} 条定时提醒：{names}",
			"archive.confirm.schedules.other": "{n} 条定时提醒：{names}",
			"archive.confirm.other.one": "{n} 项其他工作（{kind}）",
			"archive.confirm.other.other": "{n} 项其他工作（{kind}）",
			"archive.confirm.listSeparator": "、",
			"archive.confirm.action": "停止并归档",
			"archive.confirm.pending": "正在停止并归档…",
			"toast.archivedUndo": "撤销",
			"toast.archivedOr": "或",
			"toast.archivedFilter": "筛选已归档会话",
			"toast.pinFailed": "置顶失败，请稍后重试",
			"toast.unpinFailed": "取消置顶失败，请稍后重试",
			"toast.createFailed": "新建会话失败：{message}",
			"toast.forkRequiresOpen": "请先打开原会话完成迁移，再创建分支",
			"toast.openForkSource": "打开原会话",
			"sessions.count.one": "{n} 个会话",
			"sessions.count.other": "{n} 个会话",
			"actions.workspace.aria": "工作区“{name}”的操作",
			"actions.session.aria": "会话“{name}”的操作",
			"actions.archive": "归档会话",
			"actions.unarchive": "取消归档",
			"actions.pin": "置顶会话",
			"actions.unpin": "取消置顶",
			"actions.newSession": "新会话",
			"actions.newSession.aria": "在“{name}”中新建会话",
			"status.running": "进行中",
			"status.subagentsRunning.one": "{n} 个子智能体运行中",
			"status.subagentsRunning.other": "{n} 个子智能体运行中",
			"status.idle": "空闲",
			"status.waitingApproval": "等待审批",
			"status.planReview": "计划待审",
			"status.waitingAnswer": "等待回答",
			"status.compact.approval": "待审批",
			"status.compact.planReview": "计划待审",
			"status.compact.answer": "待回答",
			"status.completed": "已完成",
			"hover.created": "创建于 {time}",
			"hover.copied": "已复制",
			"date.ymd": "{y}年{m}月{d}日",
			"time.now": "刚刚",
			"time.minutes": "{n}分钟",
			"time.hours": "{n}小时",
			"time.days": "{n}天",
			"time.months": "{n}个月",
			"time.years": "{n}年",
			"time.ago": "{t}前"
		};
		/** English dictionary, checked complete against the zh key set. */
		const en = {
			"defaultWorkspace.failed": "Unable to create default workspace. Use Choose workspace to select a folder.",
			"draft.workspaceRequired": "Choose a workspace first.",
			"draft.initializationFailed": "Could not fill the draft. Please try again shortly.",
			"group.ungrouped": "Ungrouped",
			"session.new": "New Session",
			"session.untitled": "Untitled",
			"shortcut.noSession": "Select a session first",
			"shortcut.noPicker": "Directory picker unavailable",
			"shortcut.directoryBusy": "Selecting or adding a workspace",
			"shortcut.noCompletedTurn": "This session has no completed turn",
			"shortcut.forkFailed": "Could not fork the session. Try again.",
			"section.workspaces": "Workspaces",
			"section.sessions": "Sessions",
			"viewOptions.label": "View options",
			"groupBy.label": "Group by",
			"groupBy.workspace": "WorkSpace",
			"groupBy.workspaceTree": "Workspace Tree",
			"groupBy.flat": "In one list",
			"orderBy.label": "Order by",
			"orderBy.manual": "Manual",
			"orderBy.updated": "Last updated",
			"filterBy.label": "Filter sessions",
			"viewOptions.hideArchived": "Hide archived",
			"viewOptions.showArchived": "All conversations (show archived)",
			"viewOptions.onlyArchived": "Archived only",
			"sessions.expand": "Show {n} more sessions",
			"sessions.collapse": "Show less",
			"empty.none": "No sessions yet",
			"empty.noneArchived": "No archived sessions yet",
			"empty.viewOthers": "View other sessions",
			"empty.noMatches": "No matches",
			"workspace.add": "Add workspace",
			"search.sessions.aria": "Search sessions",
			"search.placeholder": "Search session names",
			"search.clear": "Clear search",
			"search.results.aria": "Search results",
			"search.pending": "Searching session history…",
			"search.noMatches": "No matching sessions",
			"search.hasMore": "Showing the first {n} results. Narrow your search.",
			"menu.addWorkspace": "Add workspace…",
			"picker.loading": "Loading workspaces…",
			"conflict.named": "A workspace named “{name}” already exists.",
			"folderError.title": "Couldn’t open folder",
			"folderError.retry": "Choose again",
			"rename": "Rename",
			"rename.workspace.title": "Rename workspace",
			"rename.session.title": "Rename session",
			"field.workspaceName": "Workspace name",
			"field.sessionName": "Session name",
			"delete.workspace": "Delete workspace",
			"delete.desc": "This removes “{name}” from the workspace list. The folder and session logs will be kept. Its sessions will appear under Ungrouped.",
			"delete.pending": "Deleting workspace…",
			"menu.fork": "Fork session",
			"menu.archiveSession": "Archive session",
			"menu.unarchiveSession": "Unarchive session",
			"menu.pinSession": "Pin session",
			"menu.unpinSession": "Unpin session",
			"menu.sessionId": "Copy Session ID",
			"toast.sessionIdCopied": "Session ID copied",
			"toast.sessionIdCopyFailed": "Copy failed. Try again.",
			"row.archived": "Archived",
			"row.pinned": "Pinned",
			"toast.archivedNotOpenable": "Archived sessions cannot be opened. Unarchive it to view.",
			"toast.archived": "Session archived. You can ",
			"toast.stoppedAndArchived": "Session stopped and archived. You can ",
			"archive.confirm.title": "Stop and archive this session?",
			"archive.confirm.desc": "“{title}” still has work in progress. Archiving stops it first; you can restore the session later from the “All conversations (show archived)” filter in the sidebar, and the stopped work will not resume on its own.",
			"archive.confirm.activity": "Work that will be stopped",
			"archive.confirm.turn": "The turn in progress",
			"archive.confirm.subagents.one": "{n} running subagent: {names}",
			"archive.confirm.subagents.other": "{n} running subagents: {names}",
			"archive.confirm.jobs.one": "{n} background job: {names}",
			"archive.confirm.jobs.other": "{n} background jobs: {names}",
			"archive.confirm.schedules.one": "{n} scheduled reminder: {names}",
			"archive.confirm.schedules.other": "{n} scheduled reminders: {names}",
			"archive.confirm.other.one": "{n} other item of work ({kind})",
			"archive.confirm.other.other": "{n} other items of work ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Stop and archive",
			"archive.confirm.pending": "Stopping and archiving…",
			"toast.archivedUndo": "undo",
			"toast.archivedOr": " or ",
			"toast.archivedFilter": "filter archived sessions",
			"toast.pinFailed": "Pin failed. Try again later.",
			"toast.unpinFailed": "Unpin failed. Try again later.",
			"toast.createFailed": "New session failed: {message}",
			"toast.forkRequiresOpen": "Open the original session to complete migration before creating a branch.",
			"toast.openForkSource": "Open original session",
			"sessions.count.one": "{n} session",
			"sessions.count.other": "{n} sessions",
			"actions.workspace.aria": "Workspace actions for {name}",
			"actions.session.aria": "Session actions for {name}",
			"actions.archive": "Archive",
			"actions.unarchive": "Unarchive",
			"actions.pin": "Pin",
			"actions.unpin": "Unpin",
			"actions.newSession": "New session",
			"actions.newSession.aria": "New session in {name}",
			"status.running": "Running",
			"status.subagentsRunning.one": "{n} subagent running",
			"status.subagentsRunning.other": "{n} subagents running",
			"status.idle": "Idle",
			"status.waitingApproval": "Waiting for approval",
			"status.planReview": "Plan awaiting review",
			"status.waitingAnswer": "Waiting for answer",
			"status.compact.approval": "Approval",
			"status.compact.planReview": "Plan review",
			"status.compact.answer": "Answer",
			"status.completed": "Completed",
			"hover.created": "Created {time}",
			"hover.copied": "Copied",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "now",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "{t} ago"
		};
		/** Japanese copy, checked against the English keys. */
		const ja = {
			"defaultWorkspace.failed": "デフォルトのワークスペースを作成できません。ワークスペースを選択してフォルダーを選んでください。",
			"draft.workspaceRequired": "先にワークスペースを選択してください。",
			"draft.initializationFailed": "下書きを埋め込めませんでした。しばらくしてからもう一度お試しください。",
			"group.ungrouped": "グループなし",
			"session.new": "新しいセッション",
			"session.untitled": "無題",
			"shortcut.noSession": "先にセッションを選択してください",
			"shortcut.noPicker": "ディレクトリピッカーを利用できません",
			"shortcut.directoryBusy": "ワークスペースを選択または追加しています",
			"shortcut.noCompletedTurn": "このセッションには完了したターンがありません",
			"shortcut.forkFailed": "セッションをフォークできませんでした。もう一度お試しください。",
			"section.workspaces": "ワークスペース",
			"section.sessions": "セッション",
			"viewOptions.label": "表示オプション",
			"groupBy.label": "グループ化",
			"groupBy.workspace": "ワークスペース",
			"groupBy.workspaceTree": "ワークスペースツリー",
			"groupBy.flat": "1つのリスト",
			"orderBy.label": "並び順",
			"orderBy.manual": "手動",
			"orderBy.updated": "最終更新",
			"filterBy.label": "セッションを絞り込む",
			"viewOptions.hideArchived": "アーカイブを非表示",
			"viewOptions.showArchived": "すべての会話（アーカイブを表示）",
			"viewOptions.onlyArchived": "アーカイブのみ",
			"sessions.expand": "さらに{n}件のセッションを表示",
			"sessions.collapse": "折りたたむ",
			"empty.none": "セッションはまだありません",
			"empty.noneArchived": "アーカイブされたセッションはまだありません",
			"empty.viewOthers": "他のセッションを表示",
			"empty.noMatches": "一致なし",
			"workspace.add": "ワークスペースを追加",
			"search.sessions.aria": "セッションを検索",
			"search.placeholder": "セッション名を検索",
			"search.clear": "検索をクリア",
			"search.results.aria": "検索結果",
			"search.pending": "セッション履歴を検索中…",
			"search.noMatches": "一致するセッションはありません",
			"search.hasMore": "最初の{n}件の結果を表示しています。検索を絞り込んでください。",
			"menu.addWorkspace": "ワークスペースを追加…",
			"picker.loading": "ワークスペースを読み込み中…",
			"conflict.named": "「{name}」という名前のワークスペースは既に存在します。",
			"folderError.title": "フォルダーを開けませんでした",
			"folderError.retry": "選び直す",
			"rename": "名前を変更",
			"rename.workspace.title": "ワークスペース名を変更",
			"rename.session.title": "セッション名を変更",
			"field.workspaceName": "ワークスペース名",
			"field.sessionName": "セッション名",
			"delete.workspace": "ワークスペースを削除",
			"delete.desc": "「{name}」をワークスペース一覧から削除します。フォルダとセッションログは保持されます。このワークスペースのセッションは「未分類」に表示されます。",
			"delete.pending": "ワークスペースを削除中…",
			"menu.fork": "セッションをフォーク",
			"menu.archiveSession": "セッションをアーカイブ",
			"menu.unarchiveSession": "セッションのアーカイブを解除",
			"menu.pinSession": "セッションをピン留め",
			"menu.unpinSession": "セッションのピン留めを解除",
			"menu.sessionId": "セッションIDをコピー",
			"toast.sessionIdCopied": "セッションIDをコピーしました",
			"toast.sessionIdCopyFailed": "コピーに失敗しました。もう一度お試しください。",
			"row.archived": "アーカイブ済み",
			"row.pinned": "ピン留め済み",
			"toast.archivedNotOpenable": "アーカイブ済みセッションは開けません。アーカイブを解除して表示してください。",
			"toast.archived": "セッションをアーカイブしました。",
			"toast.stoppedAndArchived": "セッションを停止してアーカイブしました。",
			"archive.confirm.title": "このセッションを停止してアーカイブしますか？",
			"archive.confirm.desc": "「{title}」には進行中の作業があります。アーカイブするとまず停止されます。セッションは後からサイドバーの「すべての会話（アーカイブを表示）」フィルターで復元できますが、停止された作業は自動的に再開されません。",
			"archive.confirm.activity": "停止される作業",
			"archive.confirm.turn": "進行中のターン",
			"archive.confirm.subagents.one": "実行中のサブエージェント {n} 件: {names}",
			"archive.confirm.subagents.other": "実行中のサブエージェント {n} 件: {names}",
			"archive.confirm.jobs.one": "バックグラウンドジョブ {n} 件: {names}",
			"archive.confirm.jobs.other": "バックグラウンドジョブ {n} 件: {names}",
			"archive.confirm.schedules.one": "スケジュールされたリマインダー {n} 件: {names}",
			"archive.confirm.schedules.other": "スケジュールされたリマインダー {n} 件: {names}",
			"archive.confirm.other.one": "その他の作業 {n} 件（{kind}）",
			"archive.confirm.other.other": "その他の作業 {n} 件（{kind}）",
			"archive.confirm.listSeparator": "、",
			"archive.confirm.action": "停止してアーカイブ",
			"archive.confirm.pending": "停止してアーカイブ中…",
			"toast.archivedUndo": "元に戻す",
			"toast.archivedOr": " または ",
			"toast.archivedFilter": "アーカイブ済みセッションを絞り込む",
			"toast.pinFailed": "ピン留めに失敗しました。後でもう一度お試しください。",
			"toast.unpinFailed": "ピン留めの解除に失敗しました。後でもう一度お試しください。",
			"toast.createFailed": "新しいセッションの作成に失敗しました: {message}",
			"toast.forkRequiresOpen": "ブランチを作成する前に、移行を完了するため元のセッションを開いてください。",
			"toast.openForkSource": "元のセッションを開く",
			"sessions.count.one": "セッション {n} 件",
			"sessions.count.other": "セッション {n} 件",
			"actions.workspace.aria": "{name} のワークスペース操作",
			"actions.session.aria": "{name} のセッション操作",
			"actions.archive": "アーカイブ",
			"actions.unarchive": "アーカイブを解除",
			"actions.pin": "ピン留め",
			"actions.unpin": "ピン留めを解除",
			"actions.newSession": "新しいセッション",
			"actions.newSession.aria": "{name} で新しいセッション",
			"status.running": "実行中",
			"status.subagentsRunning.one": "サブエージェント {n} 件が実行中",
			"status.subagentsRunning.other": "サブエージェント {n} 件が実行中",
			"status.idle": "待機中",
			"status.waitingApproval": "承認待ち",
			"status.planReview": "計画のレビュー待ち",
			"status.waitingAnswer": "回答待ち",
			"status.compact.approval": "承認",
			"status.compact.planReview": "計画レビュー",
			"status.compact.answer": "回答",
			"status.completed": "完了",
			"hover.created": "作成日時 {time}",
			"hover.copied": "コピーしました",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "今",
			"time.minutes": "{n}分",
			"time.hours": "{n}時間",
			"time.days": "{n}日",
			"time.months": "{n}か月",
			"time.years": "{n}年",
			"time.ago": "{t}前"
		};
		/** Spanish dictionary, checked against the English keys. */
		const es = {
			"defaultWorkspace.failed": "No se puede crear el espacio de trabajo predeterminado. Utilice Elegir espacio de trabajo para seleccionar una carpeta.",
			"draft.workspaceRequired": "Elija un espacio de trabajo primero.",
			"draft.initializationFailed": "No se pudo completar el borrador. Inténtelo de nuevo en breve.",
			"group.ungrouped": "Desagrupados",
			"session.new": "Nueva sesión",
			"session.untitled": "Sin título",
			"shortcut.noSession": "Seleccione una sesión primero",
			"shortcut.noPicker": "Selector de directorio no disponible",
			"shortcut.directoryBusy": "Seleccionar o agregar un espacio de trabajo",
			"shortcut.noCompletedTurn": "Esta sesión no tiene turno completo",
			"shortcut.forkFailed": "No se pudo bifurcar la sesión. Intentar otra vez.",
			"section.workspaces": "Espacios de trabajo",
			"section.sessions": "Sesiones",
			"viewOptions.label": "Ver opciones",
			"groupBy.label": "Agrupar por",
			"groupBy.workspace": "Espacio de trabajo",
			"groupBy.workspaceTree": "Árbol del espacio de trabajo",
			"groupBy.flat": "en una lista",
			"orderBy.label": "Ordenar por",
			"orderBy.manual": "manuales",
			"orderBy.updated": "Última actualización",
			"filterBy.label": "Filtrar sesiones",
			"viewOptions.hideArchived": "Ocultar archivado",
			"viewOptions.showArchived": "Todas las conversaciones (mostrar archivadas)",
			"viewOptions.onlyArchived": "Sólo archivado",
			"sessions.expand": "Mostrar {n} más sesiones",
			"sessions.collapse": "Mostrar menos",
			"empty.none": "Aún no hay sesiones",
			"empty.noneArchived": "Aún no hay sesiones archivadas",
			"empty.viewOthers": "Ver otras sesiones",
			"empty.noMatches": "No hay coincidencias",
			"workspace.add": "Agregar espacio de trabajo",
			"search.sessions.aria": "Buscar sesiones",
			"search.placeholder": "Buscar nombres de sesiones",
			"search.clear": "Borrar búsqueda",
			"search.results.aria": "Resultados de la búsqueda",
			"search.pending": "Buscando el historial de sesiones…",
			"search.noMatches": "No hay sesiones coincidentes",
			"search.hasMore": "Mostrando los primeros resultados de {n}. Limita tu búsqueda.",
			"menu.addWorkspace": "Agregar espacio de trabajo…",
			"picker.loading": "Cargando espacios de trabajo…",
			"conflict.named": "Ya existe un espacio de trabajo denominado \"{name}\".",
			"folderError.title": "No se pudo abrir la carpeta",
			"folderError.retry": "Elige de nuevo",
			"rename": "Cambiar nombre",
			"rename.workspace.title": "Cambiar nombre del espacio de trabajo",
			"rename.session.title": "Cambiar nombre de sesión",
			"field.workspaceName": "Nombre del espacio de trabajo",
			"field.sessionName": "Nombre de la sesión",
			"delete.workspace": "Eliminar espacio de trabajo",
			"delete.desc": "Esto elimina \"{name}\" de la lista de espacios de trabajo. Se conservarán los registros de carpetas y sesiones. Sus sesiones aparecerán en Desagrupadas.",
			"delete.pending": "Eliminando espacio de trabajo…",
			"menu.fork": "Crear una bifurcación de la sesión",
			"menu.archiveSession": "Sesión de archivo",
			"menu.unarchiveSession": "Desarchivar sesión",
			"menu.pinSession": "Fijar sesión",
			"menu.unpinSession": "Desfijar sesión",
			"menu.sessionId": "Copiar ID de sesión",
			"toast.sessionIdCopied": "ID de sesión copiada",
			"toast.sessionIdCopyFailed": "La copia falló. Intentar otra vez.",
			"row.archived": "Archivado",
			"row.pinned": "Fijado",
			"toast.archivedNotOpenable": "Las sesiones archivadas no se pueden abrir. Desarchivarlo para verlo.",
			"toast.archived": "Sesión archivada. tu puedes ",
			"toast.stoppedAndArchived": "Sesión detenida y archivada. tu puedes ",
			"archive.confirm.title": "¿Detener y archivar esta sesión?",
			"archive.confirm.desc": "“{title}” todavía tiene trabajo en progreso. Archivarlo lo detiene primero; puedes restaurar la sesión más tarde desde el filtro “Todas las conversaciones (mostrar archivadas)” en la barra lateral, y el trabajo detenido no se reanudará por sí solo.",
			"archive.confirm.activity": "Trabajo que será detenido",
			"archive.confirm.turn": "El turno en curso",
			"archive.confirm.subagents.one": "{n} ejecutando subagente: {names}",
			"archive.confirm.subagents.other": "{n} ejecutando subagentes: {names}",
			"archive.confirm.jobs.one": "Trabajo en segundo plano {n}: {names}",
			"archive.confirm.jobs.other": "Trabajos en segundo plano {n}: {names}",
			"archive.confirm.schedules.one": "Recordatorio programado {n}: {names}",
			"archive.confirm.schedules.other": "{n} recordatorios programados: {names}",
			"archive.confirm.other.one": "{n} otro elemento de trabajo ({kind})",
			"archive.confirm.other.other": "{n} otros elementos de trabajo ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Detener y archivar",
			"archive.confirm.pending": "Deteniendo y archivando…",
			"toast.archivedUndo": "deshacer",
			"toast.archivedOr": " o ",
			"toast.archivedFilter": "filtrar sesiones archivadas",
			"toast.pinFailed": "No se pudo fijar. Inténtalo de nuevo más tarde.",
			"toast.unpinFailed": "No se pudo desfijar. Inténtalo de nuevo más tarde.",
			"toast.createFailed": "Nueva sesión falló: {message}",
			"toast.forkRequiresOpen": "Abra la sesión original para completar la migración antes de crear una rama.",
			"toast.openForkSource": "Abrir sesión original",
			"sessions.count.one": "Sesión {n}",
			"sessions.count.other": "Sesiones {n}",
			"actions.workspace.aria": "Acciones del espacio de trabajo para {name}",
			"actions.session.aria": "Acciones de sesión para {name}",
			"actions.archive": "Archivo",
			"actions.unarchive": "Desarchivar",
			"actions.pin": "Fijar",
			"actions.unpin": "Desfijar",
			"actions.newSession": "Nueva sesión",
			"actions.newSession.aria": "Nueva sesión en {name}",
			"status.running": "corriendo",
			"status.subagentsRunning.one": "Subagente {n} ejecutándose",
			"status.subagentsRunning.other": "Subagentes {n} ejecutándose",
			"status.idle": "inactivo",
			"status.waitingApproval": "Esperando aprobación",
			"status.planReview": "Plan pendiente de revisión",
			"status.waitingAnswer": "esperando respuesta",
			"status.compact.approval": "Aprobación",
			"status.compact.planReview": "Revisión del plan",
			"status.compact.answer": "respuesta",
			"status.completed": "Completado",
			"hover.created": "Creado {time}",
			"hover.copied": "Copiado",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "ahora",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Hace {t}"
		};
		/** French dictionary, checked against the English keys. */
		const fr = {
			"defaultWorkspace.failed": "Impossible de créer un espace de travail par défaut. Utilisez Choisir un espace de travail pour sélectionner un dossier.",
			"draft.workspaceRequired": "Choisissez d'abord un espace de travail.",
			"draft.initializationFailed": "Impossible de remplir le projet. Veuillez réessayer sous peu.",
			"group.ungrouped": "Non groupé",
			"session.new": "Nouvelle séance",
			"session.untitled": "Sans titre",
			"shortcut.noSession": "Sélectionnez d'abord une session",
			"shortcut.noPicker": "Sélecteur de répertoire indisponible",
			"shortcut.directoryBusy": "Sélection ou ajout d'un espace de travail",
			"shortcut.noCompletedTurn": "Cette session n'a pas de tour terminé",
			"shortcut.forkFailed": "Impossible de bifurquer la session. Essayer à nouveau.",
			"section.workspaces": "Espaces de travail",
			"section.sessions": "Séances",
			"viewOptions.label": "Afficher les options",
			"groupBy.label": "Regrouper par",
			"groupBy.workspace": "Espace de travail",
			"groupBy.workspaceTree": "Arborescence de l'espace de travail",
			"groupBy.flat": "Dans une liste",
			"orderBy.label": "Commander par",
			"orderBy.manual": "Manuel",
			"orderBy.updated": "Dernière mise à jour",
			"filterBy.label": "Filtrer les sessions",
			"viewOptions.hideArchived": "Masquer les archives",
			"viewOptions.showArchived": "Toutes les conversations (afficher les archives)",
			"viewOptions.onlyArchived": "Archivé uniquement",
			"sessions.expand": "Afficher {n} plus de sessions",
			"sessions.collapse": "Afficher moins",
			"empty.none": "Aucune séance pour l'instant",
			"empty.noneArchived": "Aucune session archivée pour l'instant",
			"empty.viewOthers": "Voir les autres séances",
			"empty.noMatches": "Aucune correspondance",
			"workspace.add": "Ajouter un espace de travail",
			"search.sessions.aria": "Rechercher des sessions",
			"search.placeholder": "Rechercher des noms de sessions",
			"search.clear": "Effacer la recherche",
			"search.results.aria": "Résultats de la recherche",
			"search.pending": "Recherche dans l'historique des sessions…",
			"search.noMatches": "Aucune session correspondante",
			"search.hasMore": "Affichage des premiers résultats {n}. Affinez votre recherche.",
			"menu.addWorkspace": "Ajouter un espace de travail…",
			"picker.loading": "Chargement des espaces de travail…",
			"conflict.named": "Un espace de travail nommé «\xA0{name}\xA0» existe déjà.",
			"folderError.title": "Impossible d'ouvrir le dossier",
			"folderError.retry": "Choisir à nouveau",
			"rename": "Renommer",
			"rename.workspace.title": "Renommer l'espace de travail",
			"rename.session.title": "Renommer la session",
			"field.workspaceName": "Nom de l'espace de travail",
			"field.sessionName": "Nom de la séance",
			"delete.workspace": "Supprimer l'espace de travail",
			"delete.desc": "Cela supprime «\xA0{name}\xA0» de la liste des espaces de travail. Les journaux de dossiers et de sessions seront conservés. Ses sessions apparaîtront sous Non groupées.",
			"delete.pending": "Suppression de l'espace de travail…",
			"menu.fork": "Créer une branche de la session",
			"menu.archiveSession": "Séance d'archivage",
			"menu.unarchiveSession": "Session de désarchivage",
			"menu.pinSession": "Épingler la session",
			"menu.unpinSession": "Désépingler la session",
			"menu.sessionId": "Copier l'ID de session",
			"toast.sessionIdCopied": "ID de session copié",
			"toast.sessionIdCopyFailed": "La copie a échoué. Essayer à nouveau.",
			"row.archived": "Archivé",
			"row.pinned": "Épinglé",
			"toast.archivedNotOpenable": "Les sessions archivées ne peuvent pas être ouvertes. Désarchivez-le pour le visualiser.",
			"toast.archived": "Séance archivée. Vous pouvez ",
			"toast.stoppedAndArchived": "Session arrêtée et archivée. Vous pouvez ",
			"archive.confirm.title": "Arrêter et archiver cette session\xA0?",
			"archive.confirm.desc": "«\xA0{title}\xA0» a encore des travaux en cours. L'archivage l'arrête en premier\xA0; vous pouvez restaurer la session plus tard à partir du filtre « Toutes les conversations (afficher les archives) » dans la barre latérale, et le travail arrêté ne reprendra pas de lui-même.",
			"archive.confirm.activity": "Travaux qui seront arrêtés",
			"archive.confirm.turn": "Le tour en cours",
			"archive.confirm.subagents.one": "Sous-agent en cours d'exécution {n}\xA0: {names}",
			"archive.confirm.subagents.other": "{n} exécutant des sous-agents\xA0: {names}",
			"archive.confirm.jobs.one": "Travail en arrière-plan {n}\xA0: {names}",
			"archive.confirm.jobs.other": "Travaux en arrière-plan {n}\xA0: {names}",
			"archive.confirm.schedules.one": "Rappel programmé {n}\xA0: {names}",
			"archive.confirm.schedules.other": "Rappels programmés {n}\xA0: {names}",
			"archive.confirm.other.one": "{n} autre élément de travail ({kind})",
			"archive.confirm.other.other": "{n} autres éléments de travail ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Arrêter et archiver",
			"archive.confirm.pending": "Arrêt et archivage…",
			"toast.archivedUndo": "annuler",
			"toast.archivedOr": " ou ",
			"toast.archivedFilter": "filtrer les sessions archivées",
			"toast.pinFailed": "L’épinglage a échoué. Réessayez plus tard.",
			"toast.unpinFailed": "Impossible de désépingler. Réessayez plus tard.",
			"toast.createFailed": "Échec de la nouvelle session\xA0: {message}",
			"toast.forkRequiresOpen": "Ouvrez la session d'origine pour terminer la migration avant de créer une branche.",
			"toast.openForkSource": "Ouvrir la session originale",
			"sessions.count.one": "Séance {n}",
			"sessions.count.other": "Séances {n}",
			"actions.workspace.aria": "Actions de l'espace de travail pour {name}",
			"actions.session.aria": "Actions de session pour {name}",
			"actions.archive": "Archiver",
			"actions.unarchive": "Désarchiver",
			"actions.pin": "Épingler",
			"actions.unpin": "Désépingler",
			"actions.newSession": "Nouvelle séance",
			"actions.newSession.aria": "Nouvelle séance dans {name}",
			"status.running": "Courir",
			"status.subagentsRunning.one": "Sous-agent {n} en cours d'exécution",
			"status.subagentsRunning.other": "Sous-agents {n} en cours d'exécution",
			"status.idle": "Inactif",
			"status.waitingApproval": "En attente d'approbation",
			"status.planReview": "Plan en attente d'examen",
			"status.waitingAnswer": "En attente de réponse",
			"status.compact.approval": "Approbation",
			"status.compact.planReview": "Révision des plans",
			"status.compact.answer": "Réponse",
			"status.completed": "Terminé",
			"hover.created": "Créé {time}",
			"hover.copied": "Copié",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "maintenant",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Il y a {t}"
		};
		/** German dictionary, checked against the English keys. */
		const de = {
			"defaultWorkspace.failed": "Der Standardarbeitsbereich kann nicht erstellt werden. Verwenden Sie „Arbeitsbereich auswählen“, um einen Ordner auszuwählen.",
			"draft.workspaceRequired": "Wählen Sie zunächst einen Arbeitsbereich.",
			"draft.initializationFailed": "Der Entwurf konnte nicht ausgefüllt werden. Bitte versuchen Sie es in Kürze noch einmal.",
			"group.ungrouped": "Nicht gruppiert",
			"session.new": "Neue Sitzung",
			"session.untitled": "Ohne Titel",
			"shortcut.noSession": "Wählen Sie zunächst eine Sitzung aus",
			"shortcut.noPicker": "Verzeichnisauswahl nicht verfügbar",
			"shortcut.directoryBusy": "Auswählen oder Hinzufügen eines Arbeitsbereichs",
			"shortcut.noCompletedTurn": "Diese Sitzung hat keine abgeschlossene Runde",
			"shortcut.forkFailed": "Die Sitzung konnte nicht aufgeteilt werden. Versuchen Sie es erneut.",
			"section.workspaces": "Arbeitsbereiche",
			"section.sessions": "Sitzungen",
			"viewOptions.label": "Optionen anzeigen",
			"groupBy.label": "Gruppieren nach",
			"groupBy.workspace": "WorkSpace",
			"groupBy.workspaceTree": "Arbeitsbereichsbaum",
			"groupBy.flat": "In einer Liste",
			"orderBy.label": "Bestellen nach",
			"orderBy.manual": "Handbuch",
			"orderBy.updated": "Zuletzt aktualisiert",
			"filterBy.label": "Sitzungen filtern",
			"viewOptions.hideArchived": "Archiviert ausblenden",
			"viewOptions.showArchived": "Alle Gespräche (archiviert anzeigen)",
			"viewOptions.onlyArchived": "Nur archiviert",
			"sessions.expand": "Weitere Sitzungen anzeigen {n}",
			"sessions.collapse": "Weniger anzeigen",
			"empty.none": "Noch keine Sitzungen",
			"empty.noneArchived": "Noch keine archivierten Sitzungen",
			"empty.viewOthers": "Andere Sitzungen anzeigen",
			"empty.noMatches": "Keine Übereinstimmungen",
			"workspace.add": "Arbeitsbereich hinzufügen",
			"search.sessions.aria": "Sitzungen suchen",
			"search.placeholder": "Suchen Sie nach Sitzungsnamen",
			"search.clear": "Suche löschen",
			"search.results.aria": "Suchergebnisse",
			"search.pending": "Sitzungsverlauf wird durchsucht…",
			"search.noMatches": "Keine passenden Sitzungen",
			"search.hasMore": "Zeigt die ersten {n}-Ergebnisse. Grenzen Sie Ihre Suche ein.",
			"menu.addWorkspace": "Arbeitsbereich hinzufügen…",
			"picker.loading": "Arbeitsbereiche werden geladen…",
			"conflict.named": "Ein Arbeitsbereich mit dem Namen „{name}“ ist bereits vorhanden.",
			"folderError.title": "Der Ordner konnte nicht geöffnet werden",
			"folderError.retry": "Wählen Sie erneut",
			"rename": "Umbenennen",
			"rename.workspace.title": "Arbeitsbereich umbenennen",
			"rename.session.title": "Sitzung umbenennen",
			"field.workspaceName": "Name des Arbeitsbereichs",
			"field.sessionName": "Sitzungsname",
			"delete.workspace": "Arbeitsbereich löschen",
			"delete.desc": "Dadurch wird „{name}“ aus der Arbeitsbereichsliste entfernt. Die Ordner- und Sitzungsprotokolle werden aufbewahrt. Seine Sitzungen werden unter „Nicht gruppiert“ angezeigt.",
			"delete.pending": "Arbeitsbereich wird gelöscht…",
			"menu.fork": "Sitzung abzweigen",
			"menu.archiveSession": "Archivsitzung",
			"menu.unarchiveSession": "Sitzung dearchivieren",
			"menu.pinSession": "Sitzung anheften",
			"menu.unpinSession": "Sitzung lösen",
			"menu.sessionId": "Sitzungs-ID kopieren",
			"toast.sessionIdCopied": "Sitzungs-ID kopiert",
			"toast.sessionIdCopyFailed": "Der Kopiervorgang ist fehlgeschlagen. Versuchen Sie es erneut.",
			"row.archived": "Archiviert",
			"row.pinned": "Angepinnt",
			"toast.archivedNotOpenable": "Archivierte Sitzungen können nicht geöffnet werden. Entpacken Sie es zur Ansicht.",
			"toast.archived": "Sitzung archiviert. Du kannst ",
			"toast.stoppedAndArchived": "Sitzung gestoppt und archiviert. Du kannst ",
			"archive.confirm.title": "Diese Sitzung stoppen und archivieren?",
			"archive.confirm.desc": "„{title}“ ist noch in Arbeit. Die Archivierung stoppt es zunächst; Sie können die Sitzung später über den Filter „Alle Konversationen (archivierte anzeigen)“ in der Seitenleiste wiederherstellen, und die angehaltene Arbeit wird nicht von alleine fortgesetzt.",
			"archive.confirm.activity": "Arbeiten, die gestoppt werden",
			"archive.confirm.turn": "Die laufende Runde",
			"archive.confirm.subagents.one": "{n}, laufender Subagent: {names}",
			"archive.confirm.subagents.other": "{n}, auf dem Subagenten ausgeführt werden: {names}",
			"archive.confirm.jobs.one": "{n} Hintergrundjob: {names}",
			"archive.confirm.jobs.other": "{n} Hintergrundjobs: {names}",
			"archive.confirm.schedules.one": "{n} geplante Erinnerung: {names}",
			"archive.confirm.schedules.other": "{n} geplante Erinnerungen: {names}",
			"archive.confirm.other.one": "{n} sonstiger Arbeitsgegenstand ({kind})",
			"archive.confirm.other.other": "{n} sonstige Arbeiten ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Stoppen und archivieren",
			"archive.confirm.pending": "Stoppen und archivieren…",
			"toast.archivedUndo": "rückgängig machen",
			"toast.archivedOr": " oder ",
			"toast.archivedFilter": "Archivierte Sitzungen filtern",
			"toast.pinFailed": "Anheften fehlgeschlagen. Versuchen Sie es später erneut.",
			"toast.unpinFailed": "Lösen fehlgeschlagen. Versuchen Sie es später erneut.",
			"toast.createFailed": "Neue Sitzung fehlgeschlagen: {message}",
			"toast.forkRequiresOpen": "Öffnen Sie die ursprüngliche Sitzung, um die Migration abzuschließen, bevor Sie einen Zweig erstellen.",
			"toast.openForkSource": "Öffnen Sie die ursprüngliche Sitzung",
			"sessions.count.one": "{n}-Sitzung",
			"sessions.count.other": "{n}-Sitzungen",
			"actions.workspace.aria": "Arbeitsbereichsaktionen für {name}",
			"actions.session.aria": "Sitzungsaktionen für {name}",
			"actions.archive": "Archiv",
			"actions.unarchive": "Dearchivieren",
			"actions.pin": "Anheften",
			"actions.unpin": "Lösen",
			"actions.newSession": "Neue Sitzung",
			"actions.newSession.aria": "Neue Sitzung in {name}",
			"status.running": "Laufen",
			"status.subagentsRunning.one": "{n}-Subagent läuft",
			"status.subagentsRunning.other": "{n} Subagenten laufen",
			"status.idle": "Leerlauf",
			"status.waitingApproval": "Warten auf Genehmigung",
			"status.planReview": "Plan wartet auf Überprüfung",
			"status.waitingAnswer": "Warte auf Antwort",
			"status.compact.approval": "Zustimmung",
			"status.compact.planReview": "Planüberprüfung",
			"status.compact.answer": "Antwort",
			"status.completed": "Abgeschlossen",
			"hover.created": "Erstellt {time}",
			"hover.copied": "Kopiert",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "jetzt",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Vor {t}"
		};
		/** Russian dictionary, checked against the English keys. */
		const ru = {
			"defaultWorkspace.failed": "Невозможно создать рабочую область по умолчанию. Используйте «Выбрать рабочее пространство», чтобы выбрать папку.",
			"draft.workspaceRequired": "Сначала выберите рабочее место.",
			"draft.initializationFailed": "Не удалось заполнить черновик. Пожалуйста, повторите попытку в ближайшее время.",
			"group.ungrouped": "Разгруппировано",
			"session.new": "Новая сессия",
			"session.untitled": "Без названия",
			"shortcut.noSession": "Сначала выберите сеанс",
			"shortcut.noPicker": "Выбор каталога недоступен.",
			"shortcut.directoryBusy": "Выбор или добавление рабочего пространства",
			"shortcut.noCompletedTurn": "В этой сессии нет завершенных ходов",
			"shortcut.forkFailed": "Не удалось разветвить сеанс. Попробуйте еще раз.",
			"section.workspaces": "Рабочие пространства",
			"section.sessions": "Сессии",
			"viewOptions.label": "Посмотреть варианты",
			"groupBy.label": "Группировать по",
			"groupBy.workspace": "Рабочее пространство",
			"groupBy.workspaceTree": "Дерево рабочей области",
			"groupBy.flat": "В одном списке",
			"orderBy.label": "Заказать по",
			"orderBy.manual": "Руководство",
			"orderBy.updated": "Последнее обновление",
			"filterBy.label": "Фильтровать сеансы",
			"viewOptions.hideArchived": "Скрыть в архиве",
			"viewOptions.showArchived": "Все разговоры (показать в архиве)",
			"viewOptions.onlyArchived": "Только в архиве",
			"sessions.expand": "Показать больше сеансов {n}",
			"sessions.collapse": "Показать меньше",
			"empty.none": "Сеансов пока нет",
			"empty.noneArchived": "Архивированных сессий пока нет",
			"empty.viewOthers": "Посмотреть другие сессии",
			"empty.noMatches": "Нет совпадений",
			"workspace.add": "Добавить рабочую область",
			"search.sessions.aria": "Поиск сеансов",
			"search.placeholder": "Поиск названий сеансов",
			"search.clear": "Очистить поиск",
			"search.results.aria": "Результаты поиска",
			"search.pending": "Поиск истории сеансов…",
			"search.noMatches": "Нет подходящих сеансов",
			"search.hasMore": "Показаны первые результаты {n}. Сузьте область поиска.",
			"menu.addWorkspace": "Добавить рабочее пространство…",
			"picker.loading": "Загрузка рабочих областей…",
			"conflict.named": "Рабочая область с именем «{name}» уже существует.",
			"folderError.title": "Не удалось открыть папку",
			"folderError.retry": "Выбрать еще раз",
			"rename": "Переименовать",
			"rename.workspace.title": "Переименовать рабочую область",
			"rename.session.title": "Переименовать сеанс",
			"field.workspaceName": "Имя рабочей области",
			"field.sessionName": "Имя сеанса",
			"delete.workspace": "Удалить рабочую область",
			"delete.desc": "Это удалит «{name}» из списка рабочей области. Журналы папок и сеансов будут сохранены. Его сеансы появятся в разделе «Разгруппировано».",
			"delete.pending": "Удаление рабочей области…",
			"menu.fork": "Создать ответвление сеанса",
			"menu.archiveSession": "Архив сеанса",
			"menu.unarchiveSession": "Разархивировать сеанс",
			"menu.pinSession": "Закрепить сеанс",
			"menu.unpinSession": "Открепить сеанс",
			"menu.sessionId": "Копировать идентификатор сеанса",
			"toast.sessionIdCopied": "Идентификатор сеанса скопирован.",
			"toast.sessionIdCopyFailed": "Копировать не удалось. Попробуйте еще раз.",
			"row.archived": "В архиве",
			"row.pinned": "Закреплено",
			"toast.archivedNotOpenable": "Архивированные сеансы невозможно открыть. Разархивируйте его для просмотра.",
			"toast.archived": "Сессия заархивирована. Вы можете ",
			"toast.stoppedAndArchived": "Сеанс остановлен и заархивирован. Вы можете ",
			"archive.confirm.title": "Остановить и заархивировать этот сеанс?",
			"archive.confirm.desc": "Над «{title}» все еще ведется работа. Архивирование останавливает его первым; восстановить сессию можно позже из фильтра «Все разговоры (показать в архиве)» в боковой панели, при этом остановленная работа не возобновится сама по себе.",
			"archive.confirm.activity": "Работа, которая будет остановлена",
			"archive.confirm.turn": "Текущий ход",
			"archive.confirm.subagents.one": "{n} работающий субагент: {names}",
			"archive.confirm.subagents.other": "{n} работающие субагенты: {names}",
			"archive.confirm.jobs.one": "{n} фоновое задание: {names}",
			"archive.confirm.jobs.other": "{n} фоновые задания: {names}",
			"archive.confirm.schedules.one": "Запланированное напоминание {n}: {names}",
			"archive.confirm.schedules.other": "Запланированные напоминания {n}: {names}",
			"archive.confirm.other.one": "{n} другой элемент работы ({kind})",
			"archive.confirm.other.other": "{n} прочие работы ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Остановить и заархивировать",
			"archive.confirm.pending": "Остановка и архивирование…",
			"toast.archivedUndo": "отменить",
			"toast.archivedOr": " или ",
			"toast.archivedFilter": "фильтровать архивированные сеансы",
			"toast.pinFailed": "Не удалось закрепить. Повторите попытку позже.",
			"toast.unpinFailed": "Не удалось открепить. Повторите попытку позже.",
			"toast.createFailed": "Не удалось создать новый сеанс: {message}.",
			"toast.forkRequiresOpen": "Откройте исходный сеанс, чтобы завершить миграцию, прежде чем создавать ветку.",
			"toast.openForkSource": "Открыть исходный сеанс",
			"sessions.count.one": "Сеанс {n}",
			"sessions.count.other": "Сессии {n}",
			"actions.workspace.aria": "Действия рабочей области для {name}",
			"actions.session.aria": "Действия сеанса для {name}",
			"actions.archive": "Архив",
			"actions.unarchive": "Разархивировать",
			"actions.pin": "Закрепить",
			"actions.unpin": "Открепить",
			"actions.newSession": "Новая сессия",
			"actions.newSession.aria": "Новая сессия в {name}",
			"status.running": "Бег",
			"status.subagentsRunning.one": "Субагент {n} работает",
			"status.subagentsRunning.other": "Субагенты {n} работают",
			"status.idle": "Простой",
			"status.waitingApproval": "Ожидание одобрения",
			"status.planReview": "План ожидает рассмотрения",
			"status.waitingAnswer": "Ожидание ответа",
			"status.compact.approval": "Одобрение",
			"status.compact.planReview": "Обзор плана",
			"status.compact.answer": "Ответ",
			"status.completed": "Завершено",
			"hover.created": "Создано {time}",
			"hover.copied": "Скопировано",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "сейчас",
			"time.minutes": "{n}мин",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "{t} назад"
		};
		/** Portuguese dictionary, checked against the English keys. */
		const pt = {
			"defaultWorkspace.failed": "Não foi possível criar o espaço de trabalho padrão. Use Escolher espaço de trabalho para selecionar uma pasta.",
			"draft.workspaceRequired": "Escolha um espaço de trabalho primeiro.",
			"draft.initializationFailed": "Não foi possível preencher o rascunho. Por favor, tente novamente em breve.",
			"group.ungrouped": "Desagrupado",
			"session.new": "Nova sessão",
			"session.untitled": "Sem título",
			"shortcut.noSession": "Selecione uma sessão primeiro",
			"shortcut.noPicker": "Seletor de diretório indisponível",
			"shortcut.directoryBusy": "Selecionando ou adicionando um espaço de trabalho",
			"shortcut.noCompletedTurn": "Esta sessão não tem turno concluído",
			"shortcut.forkFailed": "Não foi possível bifurcar a sessão. Tente novamente.",
			"section.workspaces": "Espaços de trabalho",
			"section.sessions": "Sessões",
			"viewOptions.label": "Ver opções",
			"groupBy.label": "Agrupar por",
			"groupBy.workspace": "Espaço de trabalho",
			"groupBy.workspaceTree": "Árvore do espaço de trabalho",
			"groupBy.flat": "Em uma lista",
			"orderBy.label": "Encomendar por",
			"orderBy.manual": "Manuais",
			"orderBy.updated": "Última atualização",
			"filterBy.label": "Filtrar sessões",
			"viewOptions.hideArchived": "Ocultar arquivado",
			"viewOptions.showArchived": "Todas as conversas (mostrar arquivadas)",
			"viewOptions.onlyArchived": "Somente arquivado",
			"sessions.expand": "Mostrar mais {n} sessões",
			"sessions.collapse": "Mostrar menos",
			"empty.none": "Ainda não há sessões",
			"empty.noneArchived": "Ainda não há sessões arquivadas",
			"empty.viewOthers": "Ver outras sessões",
			"empty.noMatches": "Nenhuma correspondência",
			"workspace.add": "Adicionar espaço de trabalho",
			"search.sessions.aria": "Buscar sessões",
			"search.placeholder": "Pesquisar nomes de sessões",
			"search.clear": "Limpar pesquisa",
			"search.results.aria": "Resultados da pesquisa",
			"search.pending": "Pesquisando histórico da sessão…",
			"search.noMatches": "Nenhuma sessão correspondente",
			"search.hasMore": "Mostrando os primeiros {n} resultados. Restrinja sua pesquisa.",
			"menu.addWorkspace": "Adicionar espaço de trabalho…",
			"picker.loading": "Carregando áreas de trabalho…",
			"conflict.named": "Já existe um espaço de trabalho chamado “{name}”.",
			"folderError.title": "Não foi possível abrir a pasta",
			"folderError.retry": "Escolha novamente",
			"rename": "Renomear",
			"rename.workspace.title": "Renomear espaço de trabalho",
			"rename.session.title": "Renomear sessão",
			"field.workspaceName": "Nome do espaço de trabalho",
			"field.sessionName": "Nome da sessão",
			"delete.workspace": "Excluir espaço de trabalho",
			"delete.desc": "Isso remove “{name}” da lista de espaços de trabalho. A pasta e os logs de sessão serão mantidos. Suas sessões aparecerão em Desagrupado.",
			"delete.pending": "Excluindo espaço de trabalho…",
			"menu.fork": "Bifurcar sessão",
			"menu.archiveSession": "Sessão de arquivamento",
			"menu.unarchiveSession": "Desarquivar sessão",
			"menu.pinSession": "Fixar sessão",
			"menu.unpinSession": "Desafixar sessão",
			"menu.sessionId": "Copiar ID da sessão",
			"toast.sessionIdCopied": "ID da sessão copiado",
			"toast.sessionIdCopyFailed": "Falha na cópia. Tente novamente.",
			"row.archived": "Arquivado",
			"row.pinned": "Fixado",
			"toast.archivedNotOpenable": "As sessões arquivadas não podem ser abertas. Desarquive-o para visualizar.",
			"toast.archived": "Sessão arquivada. Você pode ",
			"toast.stoppedAndArchived": "Sessão interrompida e arquivada. Você pode ",
			"archive.confirm.title": "Parar e arquivar esta sessão?",
			"archive.confirm.desc": "“{title}” ainda tem trabalho em andamento. O arquivamento interrompe primeiro; você pode restaurar a sessão posteriormente a partir do filtro “Todas as conversas (mostrar arquivadas)” na barra lateral, e o trabalho interrompido não será retomado por conta própria.",
			"archive.confirm.activity": "Obra que será interrompida",
			"archive.confirm.turn": "O turno em andamento",
			"archive.confirm.subagents.one": "{n} subagente em execução: {names}",
			"archive.confirm.subagents.other": "{n} executando subagentes: {names}",
			"archive.confirm.jobs.one": "{n} trabalho em segundo plano: {names}",
			"archive.confirm.jobs.other": "{n} trabalhos em segundo plano: {names}",
			"archive.confirm.schedules.one": "{n} lembrete programado: {names}",
			"archive.confirm.schedules.other": "{n} lembretes programados: {names}",
			"archive.confirm.other.one": "{n} outro item de trabalho ({kind})",
			"archive.confirm.other.other": "{n} outros itens de trabalho ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Pare e arquive",
			"archive.confirm.pending": "Parando e arquivando…",
			"toast.archivedUndo": "desfazer",
			"toast.archivedOr": " ou ",
			"toast.archivedFilter": "filtrar sessões arquivadas",
			"toast.pinFailed": "Não foi possível fixar. Tente novamente mais tarde.",
			"toast.unpinFailed": "Não foi possível desafixar. Tente novamente mais tarde.",
			"toast.createFailed": "Falha na nova sessão: {message}",
			"toast.forkRequiresOpen": "Abra a sessão original para concluir a migração antes de criar uma ramificação.",
			"toast.openForkSource": "Abrir sessão original",
			"sessions.count.one": "{n} sessão",
			"sessions.count.other": "{n} sessões",
			"actions.workspace.aria": "Ações do espaço de trabalho para {name}",
			"actions.session.aria": "Ações de sessão para {name}",
			"actions.archive": "Arquivo",
			"actions.unarchive": "Desarquivar",
			"actions.pin": "Fixar",
			"actions.unpin": "Desafixar",
			"actions.newSession": "Nova sessão",
			"actions.newSession.aria": "Nova sessão em {name}",
			"status.running": "Correndo",
			"status.subagentsRunning.one": "{n} subagente em execução",
			"status.subagentsRunning.other": "{n} subagentes em execução",
			"status.idle": "Inativo",
			"status.waitingApproval": "Aguardando aprovação",
			"status.planReview": "Plano aguardando revisão",
			"status.waitingAnswer": "Esperando por resposta",
			"status.compact.approval": "Aprovação",
			"status.compact.planReview": "Revisão do plano",
			"status.compact.answer": "Resposta",
			"status.completed": "Concluído",
			"hover.created": "Criado {time}",
			"hover.copied": "Copiado",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "agora",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n} mês",
			"time.years": "{n}s",
			"time.ago": "{t} atrás"
		};
		//#endregion
		//#region lib/types/client/index.js
		/** Dictionary namespace owned by this plugin. */
		const NS = "workspace";
		/**
		* Required services (cordis fiber inject). The target slots are declared by
		* the ui-sidebar / ui-conversation applies, whose activation order relative
		* to this one is NOT constrained: dsh.client.inject edges are informational
		* (loading/prefetch metadata, never apply sequencing) and neither owner
		* provides a waitable service. apply therefore depends on each slot
		* declaration through `slots.inject()` instead of assuming order.
		*/
		const inject = [
			"contextMenus",
			"slots",
			"sessions",
			"workspaces",
			"locale",
			"remote",
			"remote.directoryPicker",
			"layout",
			"shortcuts",
			"remoteAccess"
		];
		/**
		* Register the browser and picker once their slot declarations are on the
		* ledger. Inject factories return plain callbacks; data reads use the
		* framework's global hooks.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			const sessions = ctx.get("sessions");
			const workspaces = ctx.get("workspaces");
			const viewHandle = createWorkspaceViewStore();
			const viewInstance = viewHandle.create();
			const viewStore = {
				...viewHandle,
				create: () => viewInstance
			};
			const rowToast = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(null);
			let toastSeq = 0;
			const notify = (toast) => {
				rowToast.set({
					...toast,
					seq: ++toastSeq
				});
			};
			const uiWorkspace = new UiWorkspaceService(ctx, ctx.remote.directoryPicker, workspaces, sessions, viewInstance.actions, notify);
			ctx.slots.provideRoot({
				hooks: { workspaces: workspaces.list },
				keyedHooks: { workspaceAccess: (workspaceId, action) => action === void 0 ? void 0 : ctx.remoteAccess.source("workspace", workspaceId, action) }
			});
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en,
				ja,
				es,
				fr,
				de,
				ru,
				pt
			}), "ui-workspace: dictionaries");
			const shortcutControls = createWorkspaceShortcutControls();
			const searchSessions = async (query, signal) => {
				const result = await sessions.search(query, signal);
				if (!result.ok) throw new Error(result.error.message);
				return result.value;
			};
			const flowSource = (hole) => ({
				getSnapshot: () => ctx.slots.entries(hole).length > 0,
				subscribe: (listener) => ctx.slots.subscribe(hole, listener)
			});
			const browserFlowSource = flowSource("sidebar.workspaces.directoryFlow");
			const hostInfo = {
				getSnapshot: () => ctx.remote.$host,
				subscribe: (listener) => ctx.on("connection/reset", listener)
			};
			const pickerFlowSource = flowSource("conversation.hero.workspace.directoryFlow");
			const openSession = (sessionId) => {
				uiWorkspace.openSession(sessionId);
			};
			const pinnedSet = derive(workspaces.list, (snapshot) => new Set(snapshot.pinnedSessionIds));
			const archivedSet = derive(workspaces.list, (snapshot) => new Set(snapshot.archivedSessionIds));
			const renameRequest = derive(shortcutControls.state, (state) => state.renameTarget);
			const archiveRequest = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(null);
			const requestSessionRename = shortcutControls.rename;
			const unarchiveSession = (sessionId) => {
				uiWorkspace.unarchiveSession(sessionId).catch((reason) => {
					console.warn("session unarchive rejected:", reason);
				});
			};
			const renameSession = async (sessionId, title) => {
				const result = await sessions.using(sessionId, { source: "workspaceOperation" }, (reference) => reference.binding.session.rename(title));
				if (!result.ok) throw new Error(result.error.message);
			};
			const pinInjected = () => ({
				hooks: {
					pinned: pinnedSet,
					archived: archivedSet
				},
				pinSession: (sessionId) => {
					uiWorkspace.pinSession(sessionId).catch(() => {
						notify({ kind: "pinFailed" });
					});
				},
				unpinSession: (sessionId) => {
					uiWorkspace.unpinSession(sessionId).catch(() => {
						notify({ kind: "unpinFailed" });
					});
				}
			});
			const archiveInjected = () => ({
				hooks: { archived: archivedSet },
				archiveSession: (sessionId) => {
					uiWorkspace.archiveSession(sessionId).then(() => {
						notify({
							kind: "archived",
							sessionId
						});
					}).catch((reason) => {
						const activity = activeSessionRefusal(reason);
						if (activity === void 0) {
							console.warn("session archive rejected:", reason);
							return;
						}
						const displayTitle = sessions.list.getSnapshot().byId[sessionId]?.displayTitle ?? sessionId;
						archiveRequest.set({
							sessionId,
							displayTitle,
							activity
						});
					});
				},
				unarchiveSession
			});
			installWorkspaceShortcuts(ctx, uiWorkspace, shortcutControls, archiveInjected().archiveSession, (reason) => {
				notify({
					kind: "shortcutForkFailed",
					reason
				});
			});
			const archiveConfirmInjected = () => ({
				hooks: { archiveRequest },
				settleSessionArchive: () => {
					archiveRequest.set(null);
				},
				stopAndArchiveSession: async (sessionId) => {
					await uiWorkspace.archiveSession(sessionId, { stopActivity: true });
					notify({
						kind: "stoppedAndArchived",
						sessionId
					});
				}
			});
			const forkInjected = () => ({ forkSession: (sessionId) => {
				uiWorkspace.forkSession(sessionId, (childId) => {
					ctx.get("productAnalytics")?.track("branch_session_click", {
						session_id: childId,
						parent_session_id: sessionId,
						click_position: "sidebar"
					});
				}, { allowMigration: false }).catch((error) => {
					if (error instanceof Error && error.name === "SessionForkError" && error.rpcError.code === "session/migration-required") notify({
						kind: "forkRequiresOpen",
						sessionId
					});
				});
			} });
			const sessionIdInjected = () => ({ copySessionId: async (sessionId) => {
				notify({ kind: await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(sessionId) ? "sessionIdCopied" : "sessionIdCopyFailed" });
			} });
			const renameInjected = () => ({ requestSessionRename });
			const renameDialogInjected = () => ({
				hooks: { renameRequest },
				settleSessionRename: shortcutControls.closeRename,
				renameSession
			});
			registerToasts(ctx, viewStore, {
				undoArchive: unarchiveSession,
				showArchived: () => {
					viewInstance.actions.setArchivedFilter("show");
				},
				openForkSource: (sessionId) => {
					if (workspaces.list.getSnapshot().archivedSessionIds.includes(sessionId)) {
						notify({ kind: "archivedNotOpenable" });
						return;
					}
					openSession(sessionId);
				}
			});
			const rowToastInjected = () => ({
				hooks: { toast: rowToast },
				dismissToast: () => {
					rowToast.set(null);
				}
			});
			const workspaceActionRequest = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(null);
			const requestWorkspaceAction = (workspaceId, displayTitle, action) => {
				const workspace = workspaces.list.getSnapshot().items.find((row) => row.workspaceId === workspaceId);
				if (workspace === void 0 || !ctx.remoteAccess.source("workspace", workspaceId, `workspace/${action}`).getSnapshot()) return;
				workspaceActionRequest.set({
					action,
					workspaceId,
					displayTitle,
					storedTitle: workspace.title
				});
			};
			ctx.slots.inject("contextMenu.icon", function* () {
				for (const [key, Icon] of Object.entries({
					"workspace.rename": _deepseek_ai_dsh_client_ui_primitives.IconEditOutlineRegular,
					"workspace.delete": _deepseek_ai_dsh_client_ui_primitives.IconTrashOutlineRegular,
					"workspace.pin": _deepseek_ai_dsh_client_ui_primitives.IconPinOutlineRegular,
					"workspace.unpin": _deepseek_ai_dsh_client_ui_primitives.IconPinFillRegular,
					"workspace.archive": _deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular,
					"workspace.unarchive": _deepseek_ai_dsh_client_ui_primitives.IconUnarchiveOutlineRegular,
					"workspace.fork": _deepseek_ai_dsh_client_ui_primitives.IconBranchOutlineRegular,
					"workspace.copy": _deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular
				})) yield ctx.slots.register({
					name: "contextMenu.icon",
					key
				}, Icon);
			});
			ctx.effect(() => ctx.contextMenus.register({
				id: "workspace.rename",
				target: "workspace",
				order: 100,
				resolve: ({ workspaceId, displayTitle }) => ctx.remoteAccess.source("workspace", workspaceId, "workspace/rename").getSnapshot() ? [{
					id: "rename",
					label: ctx.locale.bind(NS)("rename"),
					icon: { key: "workspace.rename" },
					run: () => {
						requestWorkspaceAction(workspaceId, displayTitle, "rename");
					}
				}] : []
			}), "workspace: rename menu action");
			ctx.effect(() => ctx.contextMenus.register({
				id: "workspace.delete",
				target: "workspace",
				order: 300,
				resolve: ({ workspaceId, displayTitle }) => ctx.remoteAccess.source("workspace", workspaceId, "workspace/delete").getSnapshot() ? [{
					id: "delete",
					label: ctx.locale.bind(NS)("delete.workspace"),
					icon: { key: "workspace.delete" },
					danger: true,
					separatorBefore: true,
					run: () => {
						requestWorkspaceAction(workspaceId, displayTitle, "delete");
					}
				}] : []
			}), "workspace: delete menu action");
			const browserInjected = () => ({
				openWorkspaceMenu: (workspaceId, path, displayTitle, point, mode) => {
					const target = ctx.contextMenus.active.getSnapshot();
					if (mode === "toggle" && target?.kind === "workspace" && target.value.workspaceId === workspaceId) ctx.contextMenus.close();
					else ctx.contextMenus.open({
						kind: "workspace",
						value: {
							workspaceId,
							path,
							displayTitle
						}
					}, point);
				},
				settleWorkspaceAction: () => {
					workspaceActionRequest.set(null);
				},
				openSessionMenu: (sessionId, displayTitle, point, mode) => {
					const target = ctx.contextMenus.active.getSnapshot();
					if (mode === "toggle" && target?.kind === "session" && target.value.sessionId === sessionId) ctx.contextMenus.close();
					else ctx.contextMenus.open({
						kind: "session",
						value: {
							sessionId,
							displayTitle
						}
					}, point);
				},
				startSession: (workspaceId, options) => {
					uiWorkspace.startSession(workspaceId, options);
				},
				open: openSession,
				searchSessions,
				searchResultLimit: sessions.searchResultLimit,
				requestSessionRename,
				notifyArchivedNotOpenable: () => {
					notify({ kind: "archivedNotOpenable" });
				},
				renameWorkspace: async (workspaceId, title) => {
					await workspaces.rename(workspaceId, title);
				},
				deleteWorkspace: async (workspaceId) => {
					await workspaces.delete(workspaceId);
				},
				insertWorkspaceBefore: async (workspaceId, beforeWorkspaceId) => {
					await workspaces.insertBefore(workspaceId, beforeWorkspaceId);
				},
				unarchiveSession: async (sessionId) => {
					await uiWorkspace.unarchiveSession(sessionId);
				},
				createWorkspace: (input) => workspaces.create(input),
				requestSearch: shortcutControls.search,
				requestAddWorkspace: shortcutControls.add,
				closeAddWorkspace: shortcutControls.closeAdd,
				setDirectoryBusy: shortcutControls.directoryBusy,
				hooks: {
					workspaceActionRequest,
					contextMenuTarget: ctx.contextMenus.active,
					directoryFlow: browserFlowSource,
					hostInfo,
					workspaceShortcuts: shortcutControls.state,
					shortcuts: ctx.shortcuts.catalog
				}
			});
			const pickerInjected = () => ({
				createWorkspace: (input) => workspaces.create(input),
				hooks: { directoryFlow: pickerFlowSource }
			});
			ctx.slots.inject("sidebar.workspaces", () => ctx.slots.register({
				name: "sidebar.workspaces",
				children: {
					"sidebar.workspaces.directoryFlow": {
						kind: "single",
						scope: "root"
					},
					"sidebar.workspaces.session.row.action": {
						kind: "list",
						scope: "root"
					},
					"sidebar.session.row.leading": {
						kind: "list",
						scope: "root",
						inline: true
					},
					"sidebar.session.row.trailing": {
						kind: "list",
						scope: "root",
						inline: true
					},
					"sidebar.session.row.hover": {
						kind: "list",
						scope: "root"
					}
				},
				store: viewStore,
				inject: browserInjected,
				locale: NS
			}, WorkspaceBrowser));
			ctx.slots.inject("contextMenu.content", () => ctx.slots.register({
				name: "contextMenu.content",
				key: "session",
				children: { "sidebar.workspaces.session.menu.item": {
					kind: "list",
					scope: "root",
					inject: { hooks: {
						menuOpenState: menuOpenStateFactory,
						shortcuts: ctx.shortcuts.catalog
					} }
				} }
			}, SessionMenu));
			registerSessionMenus(ctx, {
				...pinInjected(),
				...archiveInjected(),
				...renameInjected(),
				...forkInjected(),
				...sessionIdInjected()
			});
			ctx.slots.inject("sidebar.workspaces.session.row.action", function* () {
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.row.action",
					id: "archive",
					order: 100,
					locale: NS,
					inject: archiveInjected
				}, ArchiveSessionRowButton);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.row.action",
					id: "pin",
					order: 200,
					locale: NS,
					inject: pinInjected
				}, PinSessionRowButton);
			});
			ctx.slots.inject("shell.overlay", function* () {
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.session-rename",
					locale: NS,
					inject: renameDialogInjected
				}, SessionRenameDialog);
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.session-archive",
					locale: NS,
					inject: archiveConfirmInjected
				}, SessionArchiveConfirmDialog);
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.row-toast",
					inject: rowToastInjected,
					children: { "workspace.toast": {
						kind: "keyed",
						scope: "root"
					} }
				}, RowActionToast);
			});
			ctx.slots.inject("conversation.hero.workspace", () => ctx.slots.register({
				name: "conversation.hero.workspace",
				children: { "conversation.hero.workspace.directoryFlow": {
					kind: "single",
					scope: "root"
				} },
				inject: pickerInjected,
				locale: NS
			}, WorkspacePicker));
		}
		/**
		* The activity a Host `workspace/session-active` refusal reported, or nothing
		* for any other failure. The class identity check goes by name: client plugin
		* bundles do not share error-class identity.
		*/
		function activeSessionRefusal(reason) {
			if (!(reason instanceof Error) || reason.name !== "WorkspaceArchiveError") return void 0;
			const { rpcError } = reason;
			return rpcError.code === "workspace/session-active" ? rpcError.details.activity : void 0;
		}
		//#endregion

		// BEGIN smart-session-groups additions (deterministically inlined)
// Pure/runtime helpers are inlined into the official factory by build-client.mjs.
const SMART_GROUPS_MIME = 'application/x-dsh-smart-groups';

function createSmartGroupsApi(connection) {
  return async (operation, payload, signal) => {
    // A mixed-generation page must not send classification to a pre-privacy Host.
    if (operation === 'classify' && !payload?.previewId) throw new Error('preview-expired');
    const result = await connection.rpc.call('/api', 'koishi.smartGroups.' + operation, payload, signal);
    if (!result || typeof result.ok !== 'boolean') throw new Error('Invalid grouping RPC response');
    if (!result.ok) {
      const error = new Error(result.error?.message || 'Grouping request failed');
      error.code = result.error?.code;
      throw error;
    }
    return result.value;
  };
}

// Each mounted workspace owns one serialized poller. No timer or request survives disposal.
function createSmartWorkspaceController(api, workspaceId, timers = globalThis) {
  let state = { snapshot: null, error: '', busy: false, notice: '' };
  let active = false, generation = 0, timer, polling = null, pollError = '';
  const listeners = new Set(), requests = new Set();
  const publish = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn(); };
  const request = async (operation, payload) => {
    const abort = new AbortController(); requests.add(abort);
    try { return await api(operation, operation === 'models' ? {} : { workspaceId, ...payload }, abort.signal); }
    finally { requests.delete(abort); }
  };
  const refresh = () => {
    if (!active) return Promise.resolve();
    if (polling) return polling;
    const epoch = generation;
    polling = request('snapshot', {}).then(snapshot => {
      if (active && generation === epoch) {
        const current = state.snapshot;
        // A poll may have started before a successful mutation. Never roll back its revision.
        publish({ ...(current && snapshot.document.revision < current.document.revision ? {} : { snapshot }),
          ...(pollError && state.error === pollError ? { error: '' } : {}) });
        pollError = '';
      }
      return snapshot;
    }).catch(error => {
      if (active && generation === epoch && error.name !== 'AbortError') { pollError = error.message; publish({ error: error.message }); }
    }).finally(() => {
      if (generation !== epoch) return;
      polling = null;
      if (active) { timers.clearTimeout(timer); timer = timers.setTimeout(refresh, 3000); }
    });
    return polling;
  };
  return {
    getSnapshot: () => state,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    start() { if (!active) { active = true; generation++; void refresh(); } },
    stop() {
      active = false; generation++; timers.clearTimeout(timer);
      for (const abort of requests) abort.abort(); requests.clear(); polling = null;
    },
    refresh,
    async execute(operation, payload = {}) {
      if (state.busy) throw new Error('A grouping operation is already in progress');
      const epoch = generation;
      publish({ busy: true, error: '', notice: '' });
      try {
        if (operation === 'mutate' || operation === 'applyBatch') {
          if (!state.snapshot) throw new Error('Wait for workspace groups to load');
          payload = { ...payload, expectedRevision: state.snapshot.document.revision };
        }
        const result = await request(operation, payload);
        if (active && generation === epoch) {
          // The next snapshot remains authoritative; never retry a conflicting write.
          if (result?.document && (!state.snapshot || result.document.revision >= state.snapshot.document.revision)) publish({ snapshot: { ...state.snapshot, document: result.document,
            ...(Number.isSafeInteger(result.configRevision) ? { configRevision: result.configRevision } : {}) } });
          if (operation === 'classify') publish({ notice: `正在为 ${result.queued} 个会话生成分组建议。` });
          if (operation === 'applyBatch') publish({ notice: '已应用确认的分组建议。' });
          if (operation === 'cancel') publish({ notice: '已停止后续整理。已完成的调用计入用量，已应用的调整保留。' });
        }
        return result;
      } catch (error) {
        if (active && generation === epoch && error.name !== 'AbortError') publish({ error: error.message });
        throw error;
      } finally {
        if (active && generation === epoch) {
          // Wait out an older poll before issuing a post-mutation refresh.
          if (polling) await polling;
          await refresh();
          if (active && generation === epoch) publish({ busy: false });
        }
      }
    }
  };
}

function smartGroupTree(document, nodes, orderBy = 'manual') {
  const byId = new Map(document.groups.map(group => [group.id, { ...group, children: [], sessions: [], count: 0, running: 0 }]));
  const root = { id: null, children: [], sessions: [], count: 0, running: 0 };
  for (const group of byId.values()) (byId.get(group.parentId) || root).children.push(group);
  for (const node of nodes) (byId.get(document.assignments[node.id]?.groupId) || root).sessions.push(node);
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const reached = new Set();
  const visit = (group, depth, ancestors) => {
    if (depth > 3 || ancestors.has(group.id)) throw new Error('Invalid grouping tree');
    const seen = new Set(ancestors).add(group.id);
    if (group.id !== null) reached.add(group.id);
    group.children.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    group.sessions.sort((a, b) => Number(Boolean(b.blank)) - Number(Boolean(a.blank)) || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      (orderBy === 'manual' ? (document.assignments[a.id]?.order ?? index.get(a.id)) - (document.assignments[b.id]?.order ?? index.get(b.id)) : 0) || index.get(a.id) - index.get(b.id));
    group.count = group.sessions.length;
    group.running = group.sessions.filter(node => node.running).length;
    for (const child of group.children) { visit(child, depth + 1, seen); group.count += child.count; group.running += child.running; }
  };
  visit(root, 0, new Set());
  if (reached.size !== byId.size) throw new Error('Invalid grouping tree: unreachable groups');
  return root;
}

function smartVisibleSessions(nodes, requested = 5, revealIds = []) {
  const minimum = 5;
  const prefix = Math.min(nodes.length, Math.max(minimum, Number.isSafeInteger(requested) ? requested : minimum));
  const reveal = new Set(revealIds.filter(Boolean).slice(0, 2));
  // Reveal the actual row, not every preceding row. A distant active session must
  // not silently turn a compact list into hundreds of rows.
  const rows = nodes.filter((node, index) => index < prefix || reveal.has(node.id));
  return { rows, hiddenCount: nodes.length - rows.length, count: rows.length, minimum,
    requested: prefix, canCollapse: prefix > minimum };
}

function loadSmartViewState(workspaceId, storage) {
  try {
    storage ??= globalThis.localStorage;
    const raw = storage?.getItem('koishi.smartGroups.view.v1');
    if (!raw || raw.length > 131072) return { folded: {}, pages: {} };
    const all = JSON.parse(raw);
    const value = Object.hasOwn(all, workspaceId) ? all[workspaceId] : null;
    return cleanSmartViewState(value);
  } catch { return { folded: {}, pages: {} }; }
}

function cleanSmartViewState(value) {
  const result = { folded: {}, pages: {} };
  for (const kind of ['folded', 'pages']) {
    const source = value?.[kind];
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const key of Object.keys(source).slice(0, 256)) {
      if (!key || key.length > 200 || ['__proto__', 'prototype', 'constructor'].includes(key)) continue;
      const item = source[key];
      if (kind === 'folded' ? typeof item === 'boolean' : Number.isSafeInteger(item) && item >= 5 && item <= 10000) result[kind][key] = item;
    }
  }
  return result;
}

function saveSmartViewState(workspaceId, value, storage) {
  if (typeof workspaceId !== 'string' || !workspaceId || workspaceId.length > 200 || ['__proto__', 'prototype', 'constructor'].includes(workspaceId)) return;
  try {
    storage ??= globalThis.localStorage;
    const raw = storage?.getItem('koishi.smartGroups.view.v1');
    let previous;
    try { previous = raw && raw.length <= 131072 ? JSON.parse(raw) : {}; } catch { previous = {}; }
    const all = {};
    if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
      for (const key of Object.keys(previous).filter(key => key !== workspaceId && !['__proto__', 'prototype', 'constructor'].includes(key)).slice(-63)) all[key] = cleanSmartViewState(previous[key]);
    }
    all[workspaceId] = cleanSmartViewState(value);
    // Drop oldest workspace preferences before exceeding a bounded local record.
    while (JSON.stringify(all).length > 131072 && Object.keys(all).length > 1) delete all[Object.keys(all)[0]];
    storage?.setItem('koishi.smartGroups.view.v1', JSON.stringify(all));
  } catch { /* Private mode, disabled storage and quota errors must not break the sidebar. */ }
}

function smartGroupOptions(document) {
  const byId = new Map(document.groups.map(group => [group.id, group]));
  return document.groups.map(group => {
    const names = [group.name], visited = new Set([group.id]);
    let parent = byId.get(group.parentId);
    while (parent && !visited.has(parent.id)) { visited.add(parent.id); names.unshift(parent.name); parent = byId.get(parent.parentId); }
    return { id: group.id, label: names.join(' / '), depth: names.length };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

function smartDropOperation(raw, workspaceId, groupId, beforeSessionId = null, beforeGroupId = null) {
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  if (data?.workspaceId !== workspaceId) return null;
  if (data.kind === 'sessions' && Array.isArray(data.sessionIds) && data.sessionIds.length && data.sessionIds.every(id => typeof id === 'string')) {
    if (data.sessionIds.includes(beforeSessionId)) return null;
    return { type: 'assign', sessionIds: [...new Set(data.sessionIds)], groupId, beforeSessionId };
  }
  if (data.kind === 'group' && typeof data.groupId === 'string' && data.groupId !== groupId && data.groupId !== beforeGroupId)
    return { type: 'moveGroup', groupId: data.groupId, parentId: groupId, beforeGroupId };
  return null;
}

function smartBatchRequest(preview, selected, maxCalls, includeGrouped = false) {
  const limit = Math.min(50, preview.limit, preview.count);
  if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > limit) throw new Error(`本次可整理 1–${Math.max(0, limit)} 个会话`);
  if (!Array.isArray(selected) || typeof includeGrouped !== 'boolean') throw new Error('无效的选择范围');
  const allowed = new Set(preview.sessionIds);
  const sessionIds = [...new Set(selected)];
  if (!sessionIds.length) throw new Error('请至少选择一个可整理的会话');
  if (sessionIds.some(id => !allowed.has(id))) throw new Error('候选范围已变化，请重新选择');
  if (sessionIds.length > maxCalls) throw new Error('已选会话超过本次整理上限，请减少选择或提高上限');
  return { sessionIds, confirmed: true, maxCalls, includeGrouped,
    ...(preview.previewId ? { previewId: preview.previewId } : {}),
    ...(Number.isSafeInteger(preview.configRevision) && preview.configRevision >= 0 ? { configRevision: preview.configRevision } : {}) };

}


// Shared with the offline preview. Native row changes are limited to left padding
// inside the grouping wrapper; the shell and composer remain untouched.
const SMART_GROUP_INDENT = 10;
const SMART_GROUPS_CSS = `
.dsh-smart-groups{min-width:0;font:inherit;color:var(--dsw-alias-label-primary,inherit)}
.dsh-sg-toolbar,.dsh-sg-folder{display:flex;align-items:center;gap:4px;min-width:0;height:34px;box-sizing:border-box;padding:0 8px;border-radius:var(--dsw-radius-md,6px)}
.dsh-sg-toolbar{height:28px;color:var(--dsw-alias-label-tertiary,#888);font-size:12px}
.dsh-sg-toolbar-label{flex:1;min-width:0}.dsh-sg-folder:hover{background:var(--dsw-alias-interactive-bg-hover,#8881)}
.dsh-sg-button,.dsh-sg-icon-button,.dsh-sg-folder-toggle,.dsh-sg-command{font:inherit;color:inherit;border:0;background:transparent;cursor:pointer}
.dsh-sg-icon{width:16px;height:16px;display:block;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.dsh-sg-icon-button{width:24px;height:24px;padding:4px;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:var(--dsw-radius-sm,4px)}
.dsh-sg-icon-button:hover,.dsh-sg-button:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}
.dsh-sg-hover-action{opacity:0;pointer-events:none}.dsh-sg-folder:has(:focus-visible) .dsh-sg-hover-action,.dsh-sg-session:has(:focus-visible)>.dsh-sg-hover-action,.dsh-sg-toolbar:has(:focus-visible)>.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}
@media(hover:hover){.dsh-sg-folder:hover .dsh-sg-hover-action,.dsh-sg-session:hover>.dsh-sg-hover-action,.dsh-sg-toolbar:hover>.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
@media(hover:none){.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
.dsh-sg-folder-toggle{display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap,6px);min-width:0;flex:1;height:34px;padding:0;text-align:start}
.dsh-sg-glyph-slot{width:16px;height:20px;color:var(--dsw-alias-label-tertiary,#888);flex:none;display:inline-flex;align-items:center;justify-content:center}.dsh-sg-folder .dsh-sg-chevron-slot{display:none;color:var(--dsw-alias-label-caption,#888)}
@media(hover:hover){.dsh-sg-folder:hover .dsh-sg-chevron-slot{display:inline-flex}.dsh-sg-folder:hover .dsh-sg-folder-glyph{display:none}}
.dsh-sg-chevron{width:16px;height:16px;transform:rotate(0deg);transition:transform .15s var(--ds-ease-in-out,ease-in-out)}.dsh-sg-chevron[data-expanded=true],.dsh-sg-chevron-expanded{transform:rotate(90deg)}
@media(prefers-reduced-motion:reduce){.dsh-sg-chevron{transition:none;animation:none}}
.dsh-sg-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-sg-children{padding:0}.dsh-sg-lock-button{display:inline-flex;flex:none;align-items:center;justify-content:center;width:16px;height:24px;padding:0;border:0;border-radius:var(--dsw-radius-sm,4px);background:transparent;color:var(--dsw-alias-label-tertiary,#888);cursor:pointer}.dsh-sg-lock-button>.dsh-sg-icon{width:14px;height:14px}.dsh-sg-lock-button:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-lock-button:disabled{--dsh-sg-action-opacity:.4;cursor:default}.dsh-sg-lock-button:not(.dsh-sg-hover-action):disabled{opacity:.4}
.dsh-sg-session:has(:focus-visible) .dsh-sg-lock-button.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}@media(hover:hover){.dsh-sg-session:hover .dsh-sg-lock-button.dsh-sg-hover-action{opacity:var(--dsh-sg-action-opacity,1);pointer-events:auto}}
.dsh-sg-session{display:flex;align-items:center;min-width:0;position:relative;gap:2px}.dsh-sg-native{flex:1;min-width:0}.dsh-sg-folder{position:relative;border-inline-start:var(--dsh-sidebar-paint-inset,3px) solid transparent;padding-inline-start:calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px) + var(--dsh-workspace-indent,0px) + var(--dsh-sg-offset,${SMART_GROUP_INDENT}px));padding-inline-end:0;gap:2px}.dsh-sg-folder-actions{display:flex;align-items:center;gap:2px;width:50px;flex:0 0 50px}.dsh-sg-lock-slot{display:inline-flex;align-items:center;justify-content:center;width:16px;flex:0 0 16px}
.dsh-sg-more{display:block;margin:2px 0 2px 28px;padding:3px 6px;font-size:12px;color:var(--dsw-alias-label-tertiary,#888);border-radius:4px}
.dsh-sg-button{padding:5px 10px;border-radius:var(--dsw-radius-md,6px)}.dsh-sg-button:disabled,.dsh-sg-command:disabled{opacity:.4;cursor:default}.dsh-sg-icon-button:disabled{--dsh-sg-action-opacity:.4;cursor:default}.dsh-sg-icon-button:not(.dsh-sg-hover-action):disabled{opacity:.4}
.dsh-sg-error{font-size:12px;color:var(--dsw-alias-state-error-primary,#bc6464);padding:5px 8px;overflow-wrap:anywhere}
.dsh-smart-groups :where(.dsh-sg-button,.dsh-sg-icon-button,.dsh-sg-folder-toggle,.dsh-sg-lock-button,.dsh-sg-selection):focus-visible,.dsh-sg-panel :where(button,input,summary):focus-visible{outline:2px solid var(--dsw-focus-ring-color,#8998cc);outline-offset:2px}
.dsh-sg-form{display:flex;flex-direction:column;gap:14px}.dsh-sg-field{display:flex;flex-direction:column;gap:6px;font-size:13px}.dsh-sg-field>input,.dsh-sg-choice-trigger,.dsh-sg-choice-search{box-sizing:border-box;width:100%;min-width:0;height:32px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l4,#8885);border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-bg-layer-1,#8881);color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;line-height:22px}.dsh-sg-field>input:focus-visible{outline:none;border-color:var(--dsw-alias-state-business-primary,#7884b5)}.dsh-sg-choice :where(button,input):focus-visible{outline:2px solid var(--dsw-focus-ring-color,#8998cc);outline-offset:2px;border-color:var(--dsw-alias-state-business-primary,#7884b5)}
.dsh-sg-choice,.dsh-sg-choice-content,.dsh-sg-choice-list{position:static;min-width:0}.dsh-sg-choice-trigger{text-align:start;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dsh-sg-choice-trigger:disabled,.dsh-sg-choice-option:disabled{opacity:.4;cursor:default}.dsh-sg-choice-content{display:flex;flex-direction:column;gap:6px;margin-top:6px}.dsh-sg-choice-list{display:flex;flex-direction:column;max-height:160px;overflow:auto;border:.5px solid var(--dsw-alias-border-l4,#8885);border-radius:var(--dsw-radius-md,6px)}.dsh-sg-choice-option{position:static;flex:none;min-height:32px;padding:5px 8px;border:0;background:transparent;color:inherit;font:inherit;text-align:start;overflow-wrap:anywhere;cursor:pointer}.dsh-sg-choice-option:hover,.dsh-sg-choice-option[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-choice-more{position:static;align-self:flex-start}
.dsh-sg-note{font-size:12px;line-height:1.6;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#aaa);margin:0}.dsh-sg-footer{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;margin-top:6px}.dsh-sg-footer>.dsh-sg-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border:.5px solid transparent;font-size:14px;line-height:22px}.dsh-sg-footer>.dsh-sg-button:not(.dsh-sg-primary){box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsh-button-outline-color,var(--dsw-alias-border-l3,#8885))}.dsh-sg-primary{background:var(--dsw-alias-button-primary-fill,#7884b5);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dsh-sg-check{display:flex;align-items:center;gap:6px;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary,inherit);cursor:pointer}.dsh-sg-check>input{flex:0 0 auto;width:16px;height:16px;margin:0;accent-color:var(--dsw-alias-brand-primary,#7884b5);cursor:inherit}.dsh-sg-check>input:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#7884b5));outline-offset:2px}.dsh-sg-check:has(input:disabled){cursor:default;opacity:.5}
.dsh-sg-advanced{font-size:12px;color:var(--dsw-alias-label-secondary,#aaa)}.dsh-sg-advanced>summary{cursor:pointer;padding:4px 0}.dsh-sg-advanced-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
.dsh-sg-list{display:flex;flex-direction:column;gap:10px;max-height:240px;overflow:auto;padding:4px 0}.dsh-sg-list-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dsh-sg-command-list{display:flex;flex-direction:column;gap:2px}.dsh-sg-command{text-align:start;padding:9px 10px;border-radius:var(--dsw-radius-md,6px);font-size:13px}.dsh-sg-command:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}.dsh-sg-command[data-danger=true]{color:var(--dsw-alias-state-error-primary,#bc6464)}.dsh-sg-command[data-separator-before=true]{border-top:.5px solid var(--dsw-alias-border-l4,#8885);margin-top:4px}
.dsh-sg-selection-group{display:flex;flex-direction:column;gap:8px}.dsh-sg-selection-group>.dsh-sg-children{display:flex;flex-direction:column;gap:8px}.dsh-sg-review-list{max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:12px}.dsh-sg-review-item{font-size:13px;overflow-wrap:anywhere}.dsh-sg-progress{display:flex;align-items:center;gap:4px;font-size:12px}.dsh-sg-progress>button:first-child{flex:1;min-width:0;text-align:start}.dsh-sg-usage{margin:0;display:grid;grid-template-columns:1fr auto;gap:10px;font-size:13px}.dsh-sg-usage dd{margin:0;font-variant-numeric:tabular-nums}.dsh-sg-empty{padding:4px 8px;font-size:12px;color:var(--dsw-alias-label-tertiary,#888)}
.dsh-sg-settings{box-sizing:border-box;width:100%;max-width:720px;padding:0;display:flex;flex-direction:column;gap:16px;font-size:13px;line-height:1.45;container-type:inline-size}
.dsh-sg-settings .dsh-sg-settings-title{font:inherit;font-size:18px;font-weight:600;line-height:1.5;margin:0}
.dsh-sg-settings .dsh-sg-form{gap:14px;min-width:0}
.dsh-sg-settings .dsh-sg-settings-list{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.dsh-sg-settings .dsh-sg-settings-row{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;padding:10px 16px;min-height:30px;min-width:0;font-size:13px}
.dsh-sg-settings .dsh-sg-settings-row+.dsh-sg-settings-row{border-top:1px solid var(--dsw-alias-border-l1)}
.dsh-sg-settings .dsh-sg-settings-label{flex:1;min-width:0;overflow-wrap:anywhere}
.dsh-sg-settings .dsh-sg-settings-control{flex:0 1 280px;min-width:0;width:100%}
.dsh-sg-settings .dsh-sg-settings-number{flex-basis:120px;max-width:120px}
.dsh-sg-settings .dsh-sg-settings-number input{min-width:0;text-align:end;font-variant-numeric:tabular-nums}
.dsh-sg-settings .dsh-sg-settings-number>span{box-sizing:border-box;max-width:100%}
.dsh-sg-settings .dsh-sg-settings-number:has(input[aria-invalid=true]){outline:1px solid var(--dsw-alias-state-error-primary);border-radius:6px}
.dsh-sg-settings .dsh-sg-settings-control>input{box-sizing:border-box;width:100%;min-width:0;height:32px;padding:3px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dsh-sg-settings .dsh-sg-choice-trigger,.dsh-sg-settings .dsh-sg-choice-search{font-size:13px;border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsh-sg-settings .dsh-sg-choice-trigger{border-width:1px;border-radius:6px;height:auto;min-height:32px;white-space:normal;overflow-wrap:anywhere;padding-block:4px}
.dsh-sg-settings .dsh-sg-choice-trigger::before{content:"";float:inline-end;margin:6px 3px 0 8px;width:5px;height:5px;border-inline-end:1px solid currentColor;border-bottom:1px solid currentColor;transform:rotate(45deg)}
.dsh-sg-settings .dsh-sg-choice-trigger[aria-expanded=true]::before{margin-top:9px;transform:rotate(225deg)}
.dsh-sg-settings .dsh-sg-choice-trigger:hover:not(:disabled),.dsh-sg-settings .dsh-sg-choice-trigger[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sg-settings .dsh-sg-settings-advanced{border-bottom:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-sg-settings .dsh-sg-settings-advanced>summary{padding:10px 0;cursor:pointer}
.dsh-sg-settings .dsh-sg-settings-advanced>.dsh-sg-settings-list{margin:4px 0 14px;color:var(--dsw-alias-label-primary)}
.dsh-sg-settings .dsh-sg-error{margin:0;padding:0;color:var(--dsw-alias-state-error-primary);font-size:12px}
.dsh-sg-settings .dsh-sg-note{color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-sg-settings .dsh-sg-footer{margin:0}
.dsh-sg-settings>.dsh-sg-button{align-self:flex-start}
.dsh-sg-settings :where(button,input,summary):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
@container(max-width:460px){.dsh-sg-settings .dsh-sg-settings-row{flex-direction:column;align-items:stretch;gap:8px;padding:12px}.dsh-sg-settings .dsh-sg-settings-control{flex-basis:auto}.dsh-sg-settings .dsh-sg-settings-number{align-self:flex-end}}

.dsh-sg-panel{position:static;min-width:0;margin:4px 8px 8px;padding:10px 0;border-block:1px solid var(--dsw-alias-border-l4,#8884);font-size:13px}
.dsh-sg-panel-header{display:flex;align-items:center;gap:8px;margin-bottom:10px}.dsh-sg-panel-header h3{flex:1;min-width:0;margin:0;font:inherit;font-weight:500;overflow-wrap:anywhere}
.dsh-sg-native .dshSgRows_sessionRow{padding-inline-start:calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px) + var(--dsh-workspace-indent,0px) + var(--dsh-sg-offset,${SMART_GROUP_INDENT}px))}
.dsh-sg-name{font-size:14px;line-height:20px}
`;

function createSmartGroupsComponents(React, WorkspaceBrowser, nativeIcons = {}) {
  const h = React.createElement, Context = React.createContext(null);
  const safely = task => { void task().catch(() => {}); }; // controller retains errors; inline surfaces display them
  const ignoredDrag = { start() {}, end() {}, hover() {}, drop() {}, active: false, marker: null };
  // Native primitives own appearance; fallback CSS is only for the offline preview.
  const actionButton = (label, { variant = 'outline', ...props } = {}) => h(nativeIcons.Button || 'button', { type: 'button', ...(nativeIcons.Button ? { variant } : { className: `dsh-sg-button${variant === 'primary' ? ' dsh-sg-primary' : ''}` }), 'data-smart-action': label, ...props }, label);
  const button = (label, onClick, disabled = false, extra = {}) => {
    if (!nativeIcons.Button || /dsh-sg-(more|command)\b/.test(extra.className || '')) return h('button', { type: 'button', className: 'dsh-sg-button', onClick, disabled, 'data-smart-action': label, ...extra }, label);
    const { className, ...props } = extra;
    return actionButton(label, { variant: className?.includes('dsh-sg-primary') ? 'primary' : 'ghost', size: 'sm', onClick, disabled, ...props });
  };
  const icon = (name, extra = {}) => name === 'more' && nativeIcons.IconEllipsisOutlineRegular ? h(nativeIcons.IconEllipsisOutlineRegular, {}) : name === 'plus-circle' && nativeIcons.IconNewChatOutlineRegular ? h(nativeIcons.IconNewChatOutlineRegular, { size: 14 }) :
    name === 'folder' && nativeIcons.IconFolderCloseRegular ? h(nativeIcons.IconFolderCloseRegular, {}) :
    name === 'folder-open' && nativeIcons.IconFolderOpenRegular ? h(nativeIcons.IconFolderOpenRegular, {}) :
    name === 'chevron' && nativeIcons.IconTriangleRightFillRegular ? h(nativeIcons.IconTriangleRightFillRegular, { className: `dsh-sg-chevron${extra['data-expanded'] ? ' dsh-sg-chevron-expanded' : ''}` }) :
    name === 'close' && nativeIcons.IconCloseOutlineRegular ? h(nativeIcons.IconCloseOutlineRegular, {}) : h('svg', { viewBox: '0 0 20 20', className: 'dsh-sg-icon', 'aria-hidden': true, ...extra },
    name === 'folder' || name === 'folder-open' ? h('path', { d: 'M2.5 5.5h5l2-2h3l2 2h3v10.5h-15z' }) :
    name === 'lock' || name === 'unlock' ? h(React.Fragment, null, h('rect', { x: 5, y: 9, width: 10, height: 8, rx: 2 }), h('path', { d: name === 'lock' ? 'M7 9V6a3 3 0 0 1 6 0v3' : 'M7 9V6a3 3 0 0 1 5.5-1.7' })) :
    name === 'chevron' ? h('path', { d: 'm8 5 5 5-5 5' }) :
    name === 'close' ? h('path', { d: 'm5 5 10 10M15 5 5 15' }) :
    name === 'plus-circle' ? h(React.Fragment, null, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 8v8M8 12h8' })) :
    h(React.Fragment, null, [4, 10, 16].map(cx => h('circle', { key: cx, cx, cy: 10, r: 1, fill: 'currentColor', stroke: 'none' }))));
  const iconButton = (label, onClick, disabled = false, extra = {}) => h('button', { type: 'button', className: 'dsh-sg-icon-button dsh-sg-hover-action', 'aria-label': label, 'aria-expanded': false, onClick, disabled, ...extra }, icon('more'));
  const newSessionIconButton = props => h('button', { type: 'button', className: 'dsh-sg-icon-button dsh-sg-hover-action', ...props }, icon('plus-circle', { viewBox: '0 0 24 24' }));
  const folderGlyph = expanded => h(React.Fragment, null,
    h('span', { className: 'dsh-sg-glyph-slot dsh-sg-folder-glyph', 'aria-hidden': true }, icon(expanded ? 'folder-open' : 'folder')),
    h('span', { className: 'dsh-sg-glyph-slot dsh-sg-chevron-slot', 'aria-hidden': true }, icon('chevron', { className: 'dsh-sg-icon dsh-sg-chevron', 'data-expanded': expanded })));
  // Both lock states share the same hover/keyboard/touch visibility and gutter.
  const lockSlot = (locked, subject, onToggle, disabled = false) => {
    const label = `${locked ? '解锁' : '锁定'}${subject || ''}`;
    return h('span', { className: 'dsh-sg-lock-slot', 'aria-hidden': onToggle ? undefined : true }, onToggle && h('button', { type: 'button', className: 'dsh-sg-lock-button dsh-sg-hover-action', 'aria-label': label, 'aria-pressed': Boolean(locked), disabled, onClick: event => { event.stopPropagation(); if (!disabled) onToggle(); } }, icon(locked ? 'lock' : 'unlock')));
  };
  const errorMessage = error => ({ 'privacy-changed': '记忆权限已变更，请重新选择会话。', 'preview-expired': '预览已失效，请重新选择会话。', 'revision-conflict': '分组已在其他位置更新，请刷新后重试。', 'storage-unavailable': '分组存储暂不可用。', 'created-session-needs-group-review': '会话已创建，分组结果待核对，请检查会话位置。', 'created-session-open-failed': '会话已创建并移入分组，但未能打开，请从分组中选择会话。', 'session-create-failed': '新建会话未完成，请稍后重试。', 'session-create-pending': '正在新建会话，请稍候。', 'session-create-unavailable': '当前无法新建会话。', 'group-not-found': '目标分组已不存在，请刷新后重试。', 'invalid-input': '请检查名称、层级或排序位置。', 'session-locked': '该会话已锁定，请先明确解锁。', 'model-required': '请先在「设置 → 会话分组」选择服务商和模型。', 'global-settings-changed': '全局分组设置已更新，请重新核对后确认。', 'settings-changed': '全局分组设置正在更新，请稍后重试。', 'global-settings-choice-required': '请先在「设置 → 会话分组」选择全局配置。', 'global-settings-required': '请在「设置 → 会话分组」修改共享配置。', 'global-group-limit': '分组数量上限低于现有分组数量。', 'batch-active': '已有待处理建议，请先查看进度、应用或放弃本批建议。', 'batch-stale': '分组已更新，本批建议已失效；请放弃后重新选择。', 'batch-not-found-or-expired': '本批建议不存在或已过期，请重新选择会话。', 'batch-applying': '正在应用本批建议，请勿重复提交。', 'batch-already-applied': '本批建议已经应用。' }[error] || '操作未完成，请刷新分组后重试。');

  function SmartWorkspaceBrowser({ smartGroupsApi, ...props }) {
    return h(Context.Provider, { value: smartGroupsApi }, h('style', null, SMART_GROUPS_CSS), h(WorkspaceBrowser, props));
  }

  // Plugin surfaces stay in normal document flow; no portals or top-layer UI.
  function InlinePanel({ title, onClose, children, error = '' }) {
    const ref = React.useRef(null), headingId = React.useId();
    React.useEffect(() => { (ref.current?.querySelector('input,select') || ref.current?.querySelector('button'))?.focus({ preventScroll: true }); }, []);
    return h('section', { ref, className: 'dsh-sg-panel', 'aria-labelledby': headingId,
      onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } } },
      h('div', { className: 'dsh-sg-panel-header' }, h('h3', { id: headingId }, title),
        h('button', { type: 'button', className: 'dsh-sg-icon-button', 'aria-label': '收起操作', onClick: onClose }, icon('close'))),
      error && h('div', { className: 'dsh-sg-error', role: 'alert' }, errorMessage(error)), children);
  }
  function Commands({ title, items, onClose, error }) {
    return h(InlinePanel, { title, onClose, error }, h('div', { className: 'dsh-sg-command-list' },
      items.filter(Boolean).map(item => button(item.label, item.run, item.disabled, {
        key: item.label, className: 'dsh-sg-command', 'data-danger': Boolean(item.danger), 'data-separator-before': Boolean(item.separatorBefore)
      }))));
  }
  function InlineChoice({ 'aria-label': label, value = '', disabled = false, onChange, options = [] }) {
    const [open, setOpen] = React.useState(false), [query, setQuery] = React.useState(''), [limit, setLimit] = React.useState(50);
    const [activeOption, setActiveOption] = React.useState(null);
    const ref = React.useRef(null), trigger = React.useRef(null), expanded = React.useRef(false), current = React.useRef(null), listId = React.useId();
    current.current = { disabled, onChange, options };
    const close = (restoreFocus = false) => {
      expanded.current = false; setOpen(false); setQuery(''); setLimit(50); setActiveOption(null);
      if (restoreFocus && !current.current.disabled && ref.current?.contains(ref.current.ownerDocument.activeElement)) trigger.current?.focus({ preventScroll: true });
    };
    React.useEffect(() => { if (disabled) close(); }, [disabled]);
    React.useEffect(() => {
      if (!open) return;
      const document = ref.current?.ownerDocument;
      const outside = event => { if (!ref.current?.contains(event.target)) close(); };
      document?.addEventListener('pointerdown', outside);
      return () => document?.removeEventListener('pointerdown', outside);
    }, [open]);
    const selected = options.find(option => String(option.value) === String(value ?? ''));
    const search = query.trim().toLocaleLowerCase();
    const matches = options.filter(option => !search || `${option.label} ${option.value}`.toLocaleLowerCase().includes(search));
    const page = matches.slice(0, limit), valueId = listId + '-value';
    const tabStop = page.find(item => !item.disabled && item.value === activeOption)
      || page.find(item => !item.disabled && item === selected) || page.find(item => !item.disabled);
    const choose = next => {
      const latest = current.current, option = latest.options.find(item => String(item.value) === next);
      if (latest.disabled || !expanded.current || !option || option.disabled) return;
      close(true);
      const target = { value: String(option.value) };
      latest.onChange?.({ target, currentTarget: target });
    };
    return h('div', { ref, className: 'dsh-sg-choice',
      onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); },
      onKeyDown: event => { if (event.key === 'Escape' && expanded.current) { event.preventDefault(); event.stopPropagation(); close(true); } } },
      h('button', { ref: trigger, type: 'button', className: 'dsh-sg-choice-trigger', 'aria-label': label, 'aria-expanded': open && !disabled, 'aria-controls': listId, 'aria-describedby': valueId, disabled,
        onClick: () => { if (current.current.disabled) return; if (expanded.current) close(true); else { expanded.current = true; setOpen(true); } } }, h('span', { id: valueId }, selected?.label ?? String(value ?? ''))),
      open && !disabled && h('div', { className: 'dsh-sg-choice-content' },
        h(nativeIcons.Input || 'input', { className: 'dsh-sg-choice-search', 'aria-label': `搜索${label}`, value: query,
          onKeyDown: event => { if (event.key === 'Enter') event.preventDefault(); },
          onChange: event => { if (!current.current.disabled && expanded.current) { setQuery(event.target.value); setLimit(50); setActiveOption(null); } } }),
        h('div', { id: listId, role: 'listbox', 'aria-label': `${label}选项`, className: 'dsh-sg-choice-list',
          onKeyDown: event => {
            if (current.current.disabled || !expanded.current || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const buttons = Array.from(event.currentTarget.querySelectorAll('button[role="option"]:not(:disabled)'));
            if (!buttons.length) return;
            const index = buttons.indexOf(event.currentTarget.ownerDocument.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index < 0 ? buttons.length - 1 : (index + buttons.length - 1) % buttons.length);
            buttons[next].focus({ preventScroll: true });
            const bounds = event.currentTarget.getBoundingClientRect(), optionBounds = buttons[next].getBoundingClientRect();
            if (optionBounds.top < bounds.top) event.currentTarget.scrollTop -= bounds.top - optionBounds.top;
            else if (optionBounds.bottom > bounds.bottom) event.currentTarget.scrollTop += optionBounds.bottom - bounds.bottom;
          } }, page.map(option => h('button', {
          key: String(option.value), type: 'button', role: 'option', className: 'dsh-sg-choice-option', 'aria-selected': String(option.value) === String(value ?? ''), disabled: Boolean(option.disabled),
          tabIndex: option === tabStop ? 0 : -1, onFocus: () => setActiveOption(option.value),
          onClick: () => choose(String(option.value))
        }, option.label))),
        matches.length > limit && h('button', { type: 'button', className: 'dsh-sg-button dsh-sg-choice-more', 'aria-label': `显示更多${label}选项`,
          onClick: () => { if (!current.current.disabled && expanded.current) setLimit(old => old + 50); } }, '显示更多')));
  }
  function GroupSelect({ document, value, onChange, label = '目标分组', disabled = false, exclude = [], rootLabel = '未分组' }) {
    return h('label', { className: 'dsh-sg-field' }, label, h(InlineChoice, { 'aria-label': label, value: value ?? '', disabled, onChange: event => onChange(event.target.value || null),
      options: [{ value: '', label: rootLabel }, ...smartGroupOptions(document).filter(option => !exclude.includes(option.id)).map(option => ({ value: option.id, label: option.label }))] }));
  }
  function footer(onClose, submitLabel, disabled) {
    return h('div', { className: 'dsh-sg-footer' }, actionButton('取消', { onClick: onClose }), actionButton(submitLabel, { type: 'submit', variant: 'primary', disabled }));
  }
  function NameForm({ mode = 'create', group, parentId = null, mutate, busy, onClose }) {
    const [name, setName] = React.useState(group?.name || '');
    const submit = event => { event.preventDefault(); if (busy || !name.trim()) return; safely(async () => {
      await mutate(mode === 'rename' ? { type: 'renameGroup', groupId: group.id, name } : { type: 'createGroup', name, parentId }); onClose();
    }); };
    return h('form', { className: 'dsh-sg-form', onSubmit: submit },
      h('label', { className: 'dsh-sg-field' }, '分组名称', h(nativeIcons.Input || 'input', { 'aria-label': '分组名称', value: name, maxLength: 80, autoFocus: true, onChange: event => setName(event.target.value) })),
footer(onClose, mode === 'rename' ? '保存名称' : '新建分组', busy || !name.trim()));
  }
  function MoveGroupForm({ document, group, mutate, busy, onClose }) {
    const [parentId, setParentId] = React.useState(group.parentId), [beforeGroupId, setBeforeGroupId] = React.useState(null);
    const descendants = [group.id];
    for (let i = 0; i < descendants.length; i++) for (const child of document.groups) if (child.parentId === descendants[i]) descendants.push(child.id);
    return h('form', { className: 'dsh-sg-form', onSubmit: event => { event.preventDefault(); if (!busy) safely(async () => { await mutate({ type: 'moveGroup', groupId: group.id, parentId, beforeGroupId }); onClose(); }); } },
      h(GroupSelect, { document, value: parentId, onChange: value => { setParentId(value); setBeforeGroupId(null); }, label: '父分组', rootLabel: '工作区顶层', exclude: descendants, disabled: busy }),
      h('label', { className: 'dsh-sg-field' }, '排序位置', h(InlineChoice, { 'aria-label': '排序位置', value: beforeGroupId ?? '', disabled: busy, onChange: event => setBeforeGroupId(event.target.value || null),
        options: [{ value: '', label: '放在最后' }, ...document.groups.filter(item => item.parentId === parentId && !descendants.includes(item.id)).map(item => ({ value: item.id, label: `放在“${item.name}”之前` }))] })), 
footer(onClose, '移动分组', busy));
  }
  function ConfirmForm({ message, label, apply, busy, onClose }) {
    return h('form', { className: 'dsh-sg-form', onSubmit: event => { event.preventDefault(); if (!busy) safely(async () => { await apply(); onClose(); }); } }, message && h('p', { className: 'dsh-sg-note' }, message), footer(onClose, label, busy));
  }
  const sharedSettingKeys = ['provider', 'model', 'dailyLimit', 'cooldownMs', 'maxContextChars', 'confidenceThreshold', 'maxGroups'];
  const sharedSettings = value => Object.fromEntries(sharedSettingKeys.map(key => [key, value[key]]));
  const settingFields = [['dailyLimit', '每日整理额度', 1, 1000, 1], ['cooldownMs', '自动整理间隔（分钟）', 60000, 86400000, 1], ['maxContextChars', '上下文字符上限', 1000, 24000, 1], ['confidenceThreshold', '最低置信度', 0, 1, 'any'], ['maxGroups', '每个工作区的分组数量上限', 1, 1000, 1]];
  // Store only local differences; provider/model identify one route, never a mixed pair.
  const editValues = edits => Object.fromEntries(Object.entries(edits).map(([key, edit]) => [key, edit.value]));
  function settingsEdits(base, values, previous = {}) {
    const routeChanged = values.provider !== base.provider || values.model !== base.model;
    return Object.fromEntries(sharedSettingKeys.filter(key => key === 'provider' || key === 'model'
      ? routeChanged : values[key] !== base[key]).map(key => [key, { from: previous[key]?.from ?? base[key], value: values[key] }]));
  }
  function Settings({ config, providers = [], onSave, onReload, onEdit, busy = false, needsReload = false }) {
    const [edits, setEdits] = React.useState({}), [source, setSource] = React.useState('');
    const base = config.settings, draft = { ...base, ...editValues(edits) }, revision = config.revision;
    const needsChoice = config.migration?.state === 'choice-required', choices = config.migration?.choices || [];
    React.useEffect(() => {
      // If a refresh adopted a local value, later refreshes should follow the server again.
      setEdits(old => settingsEdits(base, { ...base, ...editValues(old) }, old));
    }, [base]);
    const change = values => {
      onEdit?.(); setEdits(old => settingsEdits(base, { ...base, ...editValues(old), ...values }, old));
    };
    const overlaps = Object.entries(edits).filter(([key, { from, value }]) => base[key] !== from && base[key] !== value);
    const labelOf = key => ({ provider: '服务商', model: '模型' }[key] || settingFields.find(field => field[0] === key)[1]);
    const showValue = (key, value) => value === '' ? '（空）' : key === 'cooldownMs' ? value / 60000 : value;
    const patch = (key, value) => change({ [key]: value });
    const provider = providers.find(item => item.id === draft.provider), model = provider?.models.find(item => item.id === draft.model);
    const invalidFields = settingFields.filter(([key, , min, max]) => !Number.isFinite(draft[key]) || draft[key] < min || draft[key] > max || (key !== 'confidenceThreshold' && !Number.isInteger(draft[key])));
    const validationId = React.useId();
    const catalogIssue = needsChoice && !source ? '' : !providers.length ? '暂无可用服务商。'
      : !draft.provider ? '尚未选择服务商。' : !provider ? '已选服务商不可用。'
      : provider.error ? '模型目录读取失败。' : !provider.models.length ? '当前服务商没有可用模型。'
      : !draft.model ? '尚未选择模型。' : !model ? '已选模型不可用。' : '';
    const invalid = busy || needsReload || !model || Boolean(catalogIssue) || invalidFields.length > 0 || (needsChoice && !source);
    const numberRow = ([key, label, min, max, step]) => h('label', { key, className: 'dsh-sg-settings-row' },
      h('span', { className: 'dsh-sg-settings-label' }, label), h('span', { className: 'dsh-sg-settings-control dsh-sg-settings-number' },
        h(nativeIcons.Input || 'input', { type: 'number', 'aria-label': label, 'aria-invalid': invalidFields.some(([name]) => name === key) || undefined,
          'aria-describedby': invalidFields.some(([name]) => name === key) ? validationId : undefined,
          min: key === 'cooldownMs' ? 1 : min, max: key === 'cooldownMs' ? 1440 : max, step: key === 'cooldownMs' ? 'any' : step,
          value: key === 'cooldownMs' && draft[key] !== '' ? draft[key] / 60000 : draft[key], disabled: busy || (needsChoice && !source),
          onChange: event => patch(key, event.target.value === '' ? '' : key === 'cooldownMs' ? Math.round(Number(event.target.value) * 60000) : Number(event.target.value)) })));
    return h('form', { className: 'dsh-sg-form', 'aria-label': '全局会话分组设置', onSubmit: event => { event.preventDefault(); if (!invalid) safely(() => onSave({ expectedRevision: revision, settings: sharedSettings(draft), confirmed: true })); } },
      needsChoice && h('div', { className: 'dsh-sg-form' },
        h('div', { className: 'dsh-sg-field' }, '沿用配置', h(InlineChoice, { 'aria-label': '沿用配置', value: source, disabled: busy, onChange: event => {
          const value = event.target.value; setSource(value);
          const choice = choices.find(item => item.workspaceId === value);
          setEdits(settingsEdits(base, choice?.settings || base));
        }, options: [{ value: '', label: '请选择配置来源' }, ...choices.map(choice => ({ value: choice.workspaceId, label: `${choice.title || choice.workspaceId} · ${choice.settings.provider || '未选择服务商'} / ${choice.settings.model || '未选择模型'}` })), { value: '__custom__', label: '重新设置' }] }))),
      h('div', { className: 'dsh-sg-settings-list' },
        h('div', { className: 'dsh-sg-settings-row' }, h('span', { className: 'dsh-sg-settings-label' }, '服务商'), h('div', { className: 'dsh-sg-settings-control' }, h(InlineChoice, { 'aria-label': '服务商', value: draft.provider, disabled: busy || (needsChoice && !source), onChange: event => change({ provider: event.target.value, model: '' }), options: [{ value: '', label: '请选择服务商' }, ...providers.map(item => ({ value: item.id, label: item.name || item.id }))] }))),
        h('div', { className: 'dsh-sg-settings-row' }, h('span', { className: 'dsh-sg-settings-label' }, '模型'), h('div', { className: 'dsh-sg-settings-control' }, h(InlineChoice, { 'aria-label': '模型', value: draft.model, disabled: busy || !provider?.models.length || Boolean(provider.error) || (needsChoice && !source), onChange: event => patch('model', event.target.value), options: [{ value: '', label: '请选择模型' }, ...(provider?.models || []).map(item => ({ value: item.id, label: item.name || item.id }))] }))),
        numberRow(settingFields[0])),
      catalogIssue && !needsReload && h('p', { className: provider?.error ? 'dsh-sg-error' : 'dsh-sg-note', role: provider?.error ? 'alert' : 'status' }, catalogIssue),
      h('details', { className: 'dsh-sg-settings-advanced' }, h('summary', null, '高级选项'), h('div', { className: 'dsh-sg-settings-list' }, settingFields.slice(1).map(numberRow))),
      invalidFields.length > 0 && h('p', { id: validationId, className: 'dsh-sg-error', role: 'alert' }, `请检查：${invalidFields.map(([, label]) => label).join('、')}。`),
      overlaps.length > 0 && h('div', { className: 'dsh-sg-note', role: 'status' }, overlaps.map(([key, { value }]) =>
        h('div', { key }, `${labelOf(key)}：最新 ${showValue(key, base[key])}；保留输入 ${showValue(key, value)}`))),
      h('div', { className: 'dsh-sg-footer' }, (Object.keys(edits).length > 0 || (needsChoice && source)) &&
        actionButton('放弃修改', { onClick: () => { setEdits({}); setSource(''); }, disabled: busy }),
        onReload && actionButton('重新加载设置', { onClick: onReload, disabled: busy }), actionButton('保存设置', { type: 'submit', variant: 'primary', disabled: Boolean(invalid) })));
  }
  function SmartGroupsSettings({ smartGroupsApi, settingsCss = SMART_GROUPS_CSS }) {
    const initial = { config: null, providers: [], loading: true, busy: false, needsReload: false, error: '', saved: false, version: 0 };
    const [state, setState] = React.useState(initial), owner = React.useRef(null), active = React.useRef(null), headingId = React.useId();
    const request = async payload => {
      const saving = payload !== undefined;
      if (owner.current !== smartGroupsApi || active.current || (saving && (state.needsReload || payload.expectedRevision !== state.config?.revision))) return;
      const abort = new AbortController(); active.current = abort;
      setState(old => ({ ...old, loading: !saving, busy: true, error: '', saved: false }));
      try {
        if (saving) {
          const config = await smartGroupsApi('updateGlobalSettings', payload, abort.signal);
          // Only a successful explicit save resets the editor to its committed values.
          if (active.current === abort) setState(old => ({ ...old, config, saved: true, version: old.version + 1 }));
        } else {
          const [config, catalog] = await Promise.all([smartGroupsApi('globalSettings', {}, abort.signal), smartGroupsApi('models', {}, abort.signal)]);
          if (active.current === abort) setState(old => ({ ...old, config, providers: catalog.providers, needsReload: false }));
        }
      } catch (error) {
        const code = error.code || error.message;
        if (active.current === abort) setState(old => ({ ...old, error: code, needsReload: !saving || code === 'revision-conflict' || code === 'global-settings-changed' || code === 'settings-changed' }));
      } finally {
        if (active.current === abort) {
          active.current = null; setState(old => ({ ...old, loading: false, busy: false }));
        }
      }
    };
    React.useEffect(() => {
      owner.current = smartGroupsApi; setState(initial); void request();
      return () => { owner.current = null; active.current?.abort(); active.current = null; };
    }, [smartGroupsApi]);
    const message = { 'revision-conflict': '设置已在其他位置更新，请重新加载后核对。', 'global-settings-changed': '全局设置已更新，请重新加载后核对。', 'settings-changed': '全局设置正在更新，请重新加载后重试。', 'global-settings-choice-required': '请选择要沿用的全局配置。', 'global-group-limit': '分组数量上限低于现有工作区的分组数量，请提高上限。', 'model-required': '请选择可用的服务商和模型。' }[state.error] || '读取或保存设置未完成，请重新加载后重试。';
    return h('section', { className: 'dsh-smart-groups dsh-sg-settings', 'aria-labelledby': headingId }, h('style', null, settingsCss),
      h('h2', { id: headingId, className: 'dsh-sg-settings-title' }, '会话分组'),
      state.loading && h('p', { className: 'dsh-sg-note', role: 'status' }, '正在读取全局设置…'),
      state.error && h('p', { className: 'dsh-sg-error', role: 'alert' }, message),
      state.saved && h('p', { className: 'dsh-sg-note', role: 'status' }, '全局设置已保存。'),
      state.config && h(Settings, { key: state.version, config: state.config, providers: state.providers, onSave: request, onReload: () => request(),
        onEdit: state.saved ? () => setState(old => ({ ...old, saved: false })) : undefined, busy: state.busy, needsReload: state.needsReload }),
      !state.loading && !state.config && button('重新加载设置', () => request(), state.busy));
  }
  function AutoGrouping({ document, controller, busy, onClose, configRevision = 0 }) {
    const captured = React.useRef(Object.freeze({ provider: document.settings.provider, model: document.settings.model, configRevision })).current, changed = React.useRef(false);
    if (captured.provider !== document.settings.provider || captured.model !== document.settings.model || captured.configRevision !== configRevision) changed.current = true;
    const configured = Boolean(captured.provider && captured.model), invalid = busy || !configured || changed.current;
    return h('form', { className: 'dsh-sg-form', 'aria-label': '启用本工作区自动分组', onSubmit: event => { event.preventDefault(); if (!invalid) safely(async () => { await controller.execute('mutate', { operation: { type: 'settings', patch: { enabled: true } }, configRevision: captured.configRevision }); onClose(); }); } },
      h('p', { className: 'dsh-sg-note' }, configured ? `${captured.provider} / ${captured.model}` : '请先在「设置 → 会话分组」选择全局服务商和模型。'),
      changed.current && h('p', { className: 'dsh-sg-note', role: 'alert' }, '配置已更新。'),
      footer(onClose, '启用自动分组', Boolean(invalid)));
  }
  function SelectionCheck({ label, ids, selected, onChange, disabled = false }) {
    const ref = React.useRef(null), count = ids.filter(id => selected.includes(id)).length;
    const mixed = count > 0 && count < ids.length;
    React.useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
    return h('label', { className: 'dsh-sg-check' }, h('input', { ref, type: 'checkbox', 'aria-label': label, 'aria-checked': mixed ? 'mixed' : count > 0, checked: ids.length > 0 && count === ids.length, disabled: disabled || !ids.length, onChange: event => onChange(ids, event.target.checked) }), h('span', { className: 'dsh-sg-list-label' }, label));
  }
  function BatchPreview({ preview: initialPreview, document, nodes, controller, busy, onClose, onGenerated = () => {}, orderBy = 'updated', configRevision = 0 }) {
    const [includeGrouped, setIncludeGrouped] = React.useState(false), [preview, setPreview] = React.useState(initialPreview);
    const scope = JSON.stringify([document.workspaceId, document.revision, configRevision, ...sharedSettingKeys.map(key => document.settings[key]), includeGrouped]);
    const initialScope = initialPreview.configRevision === configRevision ? scope : null;
    const scopeRef = React.useRef(initialScope), desiredScope = React.useRef(scope), mounted = React.useRef(true), [loadedScope, setLoadedScope] = React.useState(initialScope);
    desiredScope.current = scope;
    React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const eligible = value => (value?.sessionIds || []).filter(id => !document.assignments[id]?.manualLock && (includeGrouped || !document.assignments[id]?.groupId));
    const [maxCalls, setMaxCalls] = React.useState(Math.min(50, initialPreview.limit, initialPreview.count)), [selected, setSelected] = React.useState(() => eligible(initialPreview).filter(id => !document.assignments[id]?.groupId));
    const ticket = React.useRef(initialPreview), generation = React.useRef(0);
    const reset = () => { ticket.current = null; setSelected([]); setPreview(null); setMaxCalls(0); };
    const reload = () => {
      if (busy || desiredScope.current !== scope || !mounted.current) return;
      const attempt = ++generation.current;
      scopeRef.current = scope; reset(); setLoadedScope(null);
      safely(async () => {
        try {
          const result = await controller.execute('preview', { includeGrouped });
          if (mounted.current && attempt === generation.current && desiredScope.current === scope && result.configRevision === configRevision) {
            ticket.current = result; setPreview(result); setMaxCalls(Math.min(50, result.limit, result.count));
          }
        } finally {
          // A failed or obsolete preview is not a pending request. The user can
          // retry the current scope without resubmitting any model request.
          if (mounted.current && attempt === generation.current && desiredScope.current === scope) setLoadedScope(scope);
        }
      });
    };
    React.useEffect(() => {
      if (scopeRef.current === scope) return;
      if (busy) { reset(); return; }
      reload();
    }, [scope, controller, busy]);
    const loading = loadedScope !== scope, unavailable = loading || !preview;
    const ids = unavailable ? [] : eligible(preview), allowed = new Set(ids), selection = selected.filter(id => allowed.has(id));
    const limit = Math.min(50, preview?.limit ?? 0, preview?.count ?? 0);
    const candidates = nodes.filter(node => allowed.has(node.id));
    const present = new Set(candidates.map(node => node.id));
    for (const id of ids) if (!present.has(id)) candidates.push({ id, title: '无标题会话' });
    const tree = smartGroupTree(document, candidates, orderBy);
    const change = (changed, checked) => setSelected(old => checked ? [...new Set([...old, ...changed])] : old.filter(id => !changed.includes(id)));
    const descendants = group => [...group.children.flatMap(descendants), ...group.sessions.map(node => node.id)];
    const renderMembers = group => group.sessions.map(node => h(SelectionCheck, { key: node.id, label: `选择会话：${node.title || '无标题会话'}`, ids: [node.id], selected: selection, onChange: change, disabled: loading || busy }));
    const renderGroup = group => group.count > 0 && h('div', { key: group.id, className: 'dsh-sg-selection-group', 'data-group-id': group.id },
      h(SelectionCheck, { label: `${group.name}（${group.count}）`, ids: descendants(group), selected: selection, onChange: change, disabled: loading || busy }),
      h('div', { className: 'dsh-sg-children' }, group.children.map(renderGroup), renderMembers(group)));
    const invalid = busy || unavailable || !document.settings.provider || !document.settings.model || !selection.length || selection.length > maxCalls || !Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > limit;
    const generate = event => {
      event.preventDefault();
      if (invalid || ticket.current !== preview || desiredScope.current !== scope || !mounted.current) return;
      const payload = smartBatchRequest(preview, selection, maxCalls, includeGrouped);
      // Any start attempt can consume the one-use Host reference, even if the
      // response is lost. Never keep its selection or replay on refresh.
      reset();
      safely(async () => {
        const result = await controller.execute('classify', payload);
        if (mounted.current && desiredScope.current === scope) onGenerated(result);
      });
    };
    return h('form', { className: 'dsh-sg-form', 'aria-label': '选择要整理的会话', onSubmit: generate },
      nativeIcons.Checkbox ? h(nativeIcons.Checkbox, { label: '包含已分组会话', checked: includeGrouped, disabled: busy, onChange: checked => { setIncludeGrouped(checked); setSelected([]); } }) : h('label', { className: 'dsh-sg-check' }, h('input', { type: 'checkbox', 'aria-label': '包含已分组会话', checked: includeGrouped, disabled: busy, onChange: event => { setIncludeGrouped(event.target.checked); setSelected([]); } }), '包含已分组会话'),
      h('p', { className: 'dsh-sg-note', role: 'status' }, loading ? '正在获取可整理会话…' : !preview ? (busy ? '正在提交…' : '预览不可用。') : `可选 ${ids.length} 个会话 · 已选择 ${selection.length} 个${preview.privacySkipped > 0 ? ` · 已按记忆权限跳过 ${preview.privacySkipped} 个` : ''}`),
      h('div', { className: 'dsh-sg-footer' }, button('全选', () => setSelected(ids), loading || busy || !ids.length), button('清空选择', () => setSelected([]), loading || busy || !selection.length)),
      h('div', { className: 'dsh-sg-list', 'aria-label': '可整理会话分组' }, !loading && tree.children.map(renderGroup), !loading && tree.sessions.length > 0 && h('div', { className: 'dsh-sg-selection-group', 'data-group-id': '__ungrouped__' }, h(SelectionCheck, { label: `未分组（${tree.sessions.length}）`, ids: tree.sessions.map(node => node.id), selected: selection, onChange: change, disabled: busy }), h('div', { className: 'dsh-sg-children' }, renderMembers(tree)))),
      !loading && !preview && button('重新获取预览', reload, busy),
      !unavailable && !ids.length && h('p', { className: 'dsh-sg-note' }, '没有可整理会话。'),
      h('label', { className: 'dsh-sg-field' }, '本次最多整理的会话数', h(nativeIcons.Input || 'input', { type: 'number', 'aria-label': '本次最多整理的会话数', min: limit > 0 ? 1 : 0, max: limit, value: maxCalls, disabled: loading || busy || !limit, onChange: event => setMaxCalls(Number(event.target.value)) })),
      !unavailable && preview.limit === 0 && h('p', { className: 'dsh-sg-error', role: 'alert' }, '当前可用额度为零，暂时不能生成建议。'),
      selection.length > maxCalls && h('p', { className: 'dsh-sg-error', role: 'alert' }, `已选 ${selection.length} 个，超过本次上限 ${maxCalls} 个。请减少选择或提高上限。`),
      h('p', { className: 'dsh-sg-note' }, `服务商：${document.settings.provider || '未选择'}；模型：${document.settings.model || '未选择'}。本次可整理上限 ${limit} 个。`),
      footer(onClose, '生成分组建议', Boolean(invalid)));
  }
  const batchLabels = { preparing: '正在准备', queued: '排队中', running: '生成中', ready: '待核对', applying: '正在应用', applied: '已应用', skipped: '保持不变', failed: '失败，保持不变', error: '失败，保持不变', cancelled: '已停止', stale: '分组已变更，建议失效', expired: '建议已过期', discarded: '已放弃建议', 'needs-review': '不确定，保持不变' };
  const batchReasons = { 'privacy-changed': '记忆权限已变更', 'privacy-off': '记忆权限未开启或不可用', 'empty-session': '当前记忆区间没有可整理的对话', 'low-confidence': '置信度不足', 'session-locked': '会话已锁定', 'daily-limit': '已达今日额度', 'revision-conflict': '分组已更新', 'settings-changed': '全局分组设置已变更', 'global-settings-changed': '全局分组设置已变更', 'global-settings-choice-required': '需要选择全局分组配置', 'batch-expired': '建议已过期', 'empty-context': '没有足够的会话内容', 'no-dialogue': '没有可供整理的对话', 'model-required': '尚未选择模型', 'classification-failed': '生成建议失败', 'source-changed': '会话内容已变更', disabled: '自动分组已关闭', busy: '会话正在运行', ineligible: '会话暂不可整理', unchanged: '会话内容未变', cooldown: '等待整理冷却时间', cancelled: '用户停止', 'no-change': '无需调整' };
  const displayPath = path => Array.isArray(path) ? path.join(' / ') || '未分组' : path || '未分组';
  function BatchProgress({ status = {}, nodes = [], controller, busy, onClose, onRestart }) {
    const batch = status.batch, titles = new Map(nodes.map(node => [node.id, node.title || '无标题会话']));
    if (!batch) return h('div', { className: 'dsh-sg-form' }, h('p', { className: 'dsh-sg-note', role: 'status' }, '正在读取分组建议状态…'), button('刷新进度', () => safely(controller.refresh), busy));
    const items = batch.items || [], running = ['preparing', 'running', 'queued', 'applying'].includes(batch.state), finished = items.filter(item => !['running', 'queued'].includes(item.status)).length;
    return h('div', { className: 'dsh-sg-form' },
      h('p', { className: 'dsh-sg-note', role: 'status', 'aria-live': 'polite' }, `${batch.reason === 'privacy-changed' ? '记忆权限已变更，建议失效' : batchLabels[batch.state] || batch.state} · ${finished} / ${items.length} 个会话`),
      h('div', { className: 'dsh-sg-review-list' }, items.map(item => h('div', { key: item.sessionId, className: 'dsh-sg-review-item' },
        h('strong', null, titles.get(item.sessionId) || '无标题会话'), h('span', { className: 'dsh-sg-note' }, ` · ${batchLabels[item.status] || item.status}`),
        h('p', { className: 'dsh-sg-note' }, `${displayPath(item.fromPath)} → ${['ready', 'applied'].includes(item.status) ? displayPath(item.toPath) : '保持原分组'}`),
        item.reason && h('p', { className: 'dsh-sg-note' }, batchReasons[item.reason] || item.reason),
        item.confidence != null && h('p', { className: 'dsh-sg-note' }, `置信度 ${Math.round(item.confidence * 100)}%`),
        item.newGroups?.length > 0 && h('p', { className: 'dsh-sg-note' }, `拟新建分组：${item.newGroups.map(group => typeof group === 'string' ? group : displayPath(group.path || group.name)).join('、')}`)))),
      running && batch.state !== 'applying' && button('停止生成建议', () => safely(() => controller.execute('cancel')), busy),
      !running && batch.state !== 'applied' && h('div', { className: 'dsh-sg-footer' },
        button('放弃本批建议', () => safely(async () => { await controller.execute('discardBatch', { batchId: batch.id }); onClose(); }), busy),
        onRestart && button('重新选择会话', () => safely(async () => { await controller.execute('discardBatch', { batchId: batch.id }); onRestart(); }), busy),
        batch.canApply && button('确认应用分组建议', () => { if (!busy) safely(() => controller.execute('applyBatch', { batchId: batch.id, confirmed: true })); }, busy, { className: 'dsh-sg-button dsh-sg-primary' })));
  }
  function Activity({ status = {}, controller, busy }) {
    const usage = status.usage || {}, labels = { queued: '排队中', running: '处理中', applied: '已应用', 'needs-review': '待确认', cancelled: '已取消', failed: '失败', skipped: '已跳过', deferred: '已延期' };
    return h('div', { className: 'dsh-sg-form' }, h('dl', { className: 'dsh-sg-usage' }, h('dt', null, '排队任务'), h('dd', null, status.queued || 0), h('dt', null, '今日调用（全局 UTC）'), h('dd', null, usage.calls || 0), h('dt', null, '已报告输入 / 输出用量'), h('dd', null, `${usage.inputTokens || 0} / ${usage.outputTokens || 0}`)),
      usage.unreportedCalls > 0 && h('p', { className: 'dsh-sg-note' }, `${usage.unreportedCalls} 次调用未报告用量。`),
      h('div', { className: 'dsh-sg-list' }, (status.items || []).map((item, index) => h('p', { key: index, className: 'dsh-sg-note' }, `${labels[item.status] || '状态已更新'}${item.reason ? ' · ' + (batchReasons[item.reason] || errorMessage(item.reason)) : ''}`))),
      button('取消排队任务', () => safely(() => controller.execute('cancel')), busy || !(status.queued || status.running)));
  }

  function SmartWorkspaceGroups({ workspaceId, nodes, fallbackNodes, renderSession, currentId, revealSessionId, orderBy = 'updated' }) {
    const api = React.useContext(Context), controller = React.useMemo(() => createSmartWorkspaceController(api, workspaceId), [api, workspaceId]);
    const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const [view, setView] = React.useState(() => loadSmartViewState(workspaceId)), [modal, setModal] = React.useState(null);
    const [creating, setCreating] = React.useState(null), [createError, setCreateError] = React.useState(''), createInFlight = React.useRef(false), mounted = React.useRef(true);
    React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const folded = view.folded, watermarks = view.pages;
    const setFolded = update => setView(old => ({ ...old, folded: update(old.folded) }));
    const setWatermarks = update => setView(old => ({ ...old, pages: update(old.pages) }));
    React.useEffect(() => { saveSmartViewState(workspaceId, view); }, [workspaceId, view]);
    React.useEffect(() => { controller.start(); return () => controller.stop(); }, [controller]);
    const createSessionInGroup = groupId => {
      if (controller.getSnapshot().busy || createInFlight.current || !api?.createInGroup) return;
      createInFlight.current = true; setCreating(groupId); setCreateError('');
      safely(async () => {
        const revealGroup = () => {
          if (!mounted.current) return;
          const groups = controller.getSnapshot().snapshot?.document.groups || [], byId = new Map(groups.map(group => [group.id, group])), path = new Set();
          let group = byId.get(groupId);
          while (group && !path.has(group.id)) { path.add(group.id); group = byId.get(group.parentId); }
          setFolded(old => ({ ...old, ...Object.fromEntries([...path].map(id => [id, false])) }));
        };
        try {
          await api.createInGroup(workspaceId, groupId);
          await controller.refresh(); revealGroup();
        } catch (error) {
          if (mounted.current) setCreateError(error.code === 'created-session-open-failed' ? error.code : error.createdSessionId ? 'created-session-needs-group-review' : error.code || 'session-create-failed');
          await controller.refresh();
          if (error.code === 'created-session-open-failed') revealGroup();
        } finally { createInFlight.current = false; if (mounted.current) setCreating(null); }
      });
    };
    const openBatch = () => safely(async () => {
      const batch = controller.getSnapshot().snapshot?.status?.batch;
      if (batch && ['preparing', 'running', 'ready', 'cancelled', 'applying'].includes(batch.state)) { setModal({ kind: 'progress' }); return; }
      const preview = await controller.execute('preview', { includeGrouped: false }); setModal({ kind: 'preview', preview });
    });
    const toggleAuto = () => {
      const settings = controller.getSnapshot().snapshot?.document.settings;
      if (!settings) return;
      if (settings.enabled) safely(async () => { await controller.execute('mutate', { operation: { type: 'settings', patch: { enabled: false } } }); setModal(null); });
      else setModal({ kind: 'auto' });
    };
    React.useEffect(() => api?.subscribeAction?.(event => {
      if (event.workspaceId !== workspaceId) return;
      if (event.action === 'workspace') {
        if (event.command === 'create') setModal({ kind: 'create', parentId: null });
        else if (event.command === 'preview') openBatch();
        else if (event.command === 'activity') { const batch = controller.getSnapshot().snapshot?.status?.batch; setModal({ kind: batch && !['applied', 'discarded'].includes(batch.state) ? 'progress' : 'activity' }); }
        else if (event.command === 'auto') toggleAuto();
        else if (event.command === 'undo') setModal({ kind: 'undo' });
        else if (!event.command || event.command === 'manage') setModal({ kind: 'workspace' });
        return;
      }
    }, workspaceId), [api, workspaceId, nodes]);
    const document = state.snapshot?.document;
    const latestHistory = document?.history.at(-1), canUndo = Boolean(latestHistory && latestHistory.revision === document.revision && document.settings && latestHistory.priorState?.settings && Object.keys(document.settings).every(key => document.settings[key] === latestHistory.priorState.settings[key]));
    React.useEffect(() => { api?.setActionState?.(workspaceId, { canUndo, enabled: Boolean(document?.settings.enabled) }); }, [api, workspaceId, canUndo, document?.settings.enabled]);
    const revealPath = sessionIds => {
      const byId = new Map((document?.groups || []).map(group => [group.id, group])), ids = new Set();
      for (const sessionId of sessionIds.filter(Boolean)) {
        let group = byId.get(document?.assignments[sessionId]?.groupId);
        if (!group) ids.add('__ungrouped__');
        while (group && !ids.has(group.id)) { ids.add(group.id); group = byId.get(group.parentId); }
      }
      return ids;
    };
    const revealed = revealPath([currentId, revealSessionId]), lastNavigation = React.useRef(null);
    React.useEffect(() => {
      if (!document) return;
      const next = [currentId, revealSessionId], previous = lastNavigation.current;
      lastNavigation.current = next;
      if (!previous) return; // Saved explicit folds win on mount; only actual navigation reveals anew.
      const changed = next.filter((id, index) => id && id !== previous[index]);
      if (changed.length) { const ids = revealPath(changed); setFolded(old => ({ ...old, ...Object.fromEntries([...ids].map(id => [id, false])) })); }
    }, [currentId, revealSessionId, Boolean(document)]);
    const isFolded = (id, defaultClosed = true) => folded[id] ?? (defaultClosed && !revealed.has(id));
    const close = () => setModal(null), mutate = operation => controller.execute('mutate', { operation });
    const errorCode = createError || state.error;
    const error = errorCode && h('div', { role: 'alert', className: 'dsh-sg-error' }, errorMessage(errorCode), button('刷新', () => { setCreateError(''); safely(controller.refresh); }, state.busy || Boolean(creating)));
    const page = (members, key, render) => { const requested = watermarks[key] ?? 5, visible = smartVisibleSessions(members, requested, [currentId, revealSessionId]); return h(React.Fragment, null, visible.rows.map(render),
      visible.hiddenCount > 0 && button('显示更多', () => setWatermarks(old => ({ ...old, [key]: requested + 5 })), false, { className: 'dsh-sg-button dsh-sg-more', 'aria-label': '显示更多会话' }),
      requested > 5 && button('收起列表', () => setWatermarks(old => ({ ...old, [key]: 5 })), false, { className: 'dsh-sg-button dsh-sg-more' })); };
    const fallback = message => h('div', { className: 'dsh-smart-groups' }, message, page(nodes, '__ungrouped__', node => renderSession(node)));
    if (!document) return fallback(error || null);
    let tree; try { tree = smartGroupTree(document, nodes, orderBy); } catch { return fallback(h('div', { role: 'alert', className: 'dsh-sg-error' }, '分组结构暂不可用，已显示原生会话列表。')); }
    const dragPayload = (event, payload) => { event.stopPropagation(); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData(SMART_GROUPS_MIME, JSON.stringify({ workspaceId, ...payload })); };
    const acceptDrop = event => { if (Array.from(event.dataTransfer.types).includes(SMART_GROUPS_MIME)) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; } };
    const drop = (event, groupId, beforeSessionId = null) => { const raw = event.dataTransfer.getData(SMART_GROUPS_MIME); if (!raw) return; event.preventDefault(); event.stopPropagation(); const operation = smartDropOperation(raw, workspaceId, groupId, beforeSessionId); if (operation && !state.busy && !creating) safely(() => mutate(operation)); };
    const renderNode = (node, groupId, depth) => h('div', { key: node.id, className: 'dsh-sg-session', style: { '--dsh-sg-offset': `${depth * SMART_GROUP_INDENT}px` },
      onDragStartCapture: event => dragPayload(event, { kind: 'sessions', sessionIds: [node.id] }), onDragOverCapture: acceptDrop, onDropCapture: event => drop(event, groupId, node.id) },
      h('div', { className: 'dsh-sg-native' }, renderSession(node, ignoredDrag)),
      lockSlot(document.assignments[node.id]?.manualLock, '会话分组', () => safely(() => mutate({ type: document.assignments[node.id]?.manualLock ? 'unlockSessions' : 'lockSessions', sessionIds: [node.id] })), state.busy || Boolean(creating)));
    const members = (group, depth = 1) => page(group.sessions, group.id ?? '__ungrouped__', node => renderNode(node, group.id, depth));
    const renderGroup = (group, depth) => h('div', { key: group.id, role: 'treeitem', 'aria-level': depth, 'aria-expanded': !isFolded(group.id) },
      h('div', { className: 'dsh-sg-folder', style: { '--dsh-sg-offset': `${depth * SMART_GROUP_INDENT}px` }, draggable: !state.busy && !creating, onDragStart: event => dragPayload(event, { kind: 'group', groupId: group.id }), onDragOver: acceptDrop, onDrop: event => drop(event, group.id) },
        h('button', { type: 'button', className: 'dsh-sg-folder-toggle', 'aria-label': `${isFolded(group.id) ? '展开' : '折叠'}分组：${group.name}`, 'aria-expanded': !isFolded(group.id), onClick: () => setFolded(old => ({ ...old, [group.id]: !isFolded(group.id) })) },
          folderGlyph(!isFolded(group.id)), h('span', { className: 'dsh-sg-name' }, group.name)),
        h('div', { className: 'dsh-sg-folder-actions' },
          iconButton(`分组操作：${group.name}`, () => setModal(old => old?.kind === 'group' && old.groupId === group.id ? null : { kind: 'group', groupId: group.id, depth }), state.busy || Boolean(creating), { 'aria-expanded': modal?.groupId === group.id } ),
          newSessionIconButton({ 'aria-label': `在“${group.name}”中新建会话`, 'aria-busy': creating === group.id, disabled: state.busy || Boolean(creating) || !api?.createInGroup, onClick: () => createSessionInGroup(group.id) })),
        lockSlot(group.manualLock, '分组名称和位置', () => safely(() => mutate({ type: group.manualLock ? 'unlockGroup' : 'lockGroup', groupId: group.id })), state.busy || Boolean(creating))), 
      makePanel(group.id),
      !isFolded(group.id) && h('div', { role: 'group', className: 'dsh-sg-children' }, group.children.map(child => renderGroup(child, depth + 1)), members(group, depth + 1)));
    const makePanel = (groupId = null) => {
      if (!modal || (modal.groupId ?? modal.parentId ?? null) !== groupId) return null;
      const group = document.groups.find(item => item.id === modal.groupId), common = { busy: state.busy, onClose: close }, wrap = (title, child) => h(InlinePanel, { title, onClose: close, error: state.error }, child);
      if (modal.kind === 'workspace') return h(Commands, { title: '分组', onClose: () => setModal(old => old === modal ? null : old), error: state.error, anchor: modal.anchor, items: [
        { label: '新建分组', run: () => setModal({ kind: 'create', parentId: null }) },
        { label: document.settings.enabled ? '停用自动分组' : '启用自动分组', disabled: state.busy, run: toggleAuto },
        { label: '预览 AI 批量整理', disabled: state.busy, run: openBatch },
        { label: '整理记录与用量', run: () => setModal({ kind: 'activity' }) },
        { label: '撤销最近的 AI 调整', disabled: state.busy || !canUndo, run: () => setModal({ kind: 'undo' }) }
      ] });
      if (modal.kind === 'group' && group) return h(Commands, { title: group.name, onClose: () => setModal(old => old === modal ? null : old), error: state.error, anchor: modal.anchor, items: [
        modal.depth < 3 && { label: '新建子分组', run: () => setModal({ kind: 'create', parentId: group.id }) },
        { label: '重命名', run: () => setModal({ kind: 'rename', groupId: group.id }) }, { label: '移动分组', run: () => setModal({ kind: 'moveGroup', groupId: group.id }) },
        { label: '解散分组', danger: true, separatorBefore: true, run: () => setModal({ kind: 'dissolve', groupId: group.id }) }
      ] });
      if (modal.kind === 'create') return wrap(modal.parentId ? '新建子分组' : '新建分组', h(NameForm, { ...common, parentId: modal.parentId, mutate }));
      if (modal.kind === 'rename' && group) return wrap('重命名分组', h(NameForm, { ...common, mode: 'rename', group, mutate }));
      if (modal.kind === 'moveGroup' && group) return wrap(`移动“${group.name}”`, h(MoveGroupForm, { ...common, document, group, mutate }));
      if (modal.kind === 'dissolve' && group) return wrap('解散分组', h(ConfirmForm, { ...common, message: group.name, label: '确认解散', apply: () => mutate({ type: 'dissolveGroup', groupId: group.id, confirmed: true }) }));
      if (modal.kind === 'undo') return wrap('撤销 AI 调整', h(ConfirmForm, { ...common, message: '', label: '确认撤销', apply: () => mutate({ type: 'undo', confirmed: true }) }));
      if (modal.kind === 'auto') return wrap('启用本工作区自动分组', h(AutoGrouping, { ...common, document, controller, configRevision: state.snapshot.configRevision }));
      if (modal.kind === 'preview') return wrap('选择要整理的会话', h(BatchPreview, { ...common, document, nodes, controller, orderBy, configRevision: state.snapshot.configRevision, preview: modal.preview, onGenerated: () => setModal(old => old?.kind === 'preview' ? { kind: 'progress' } : old) }));
      if (modal.kind === 'progress') return wrap('分组建议 · 进度与核对', h(BatchProgress, { ...common, status: state.snapshot.status, nodes, controller, onRestart: openBatch }));
      if (modal.kind === 'activity') return wrap('整理记录与用量', h(Activity, { ...common, status: state.snapshot.status, controller }));
      return null;
    };
    const inboxHasSessions = tree.sessions.some(node => !node.blank), inboxFolded = inboxHasSessions && isFolded('__ungrouped__', tree.children.length > 0), batch = state.snapshot.status?.batch;
    const runningBatch = batch && ['preparing', 'running', 'queued', 'applying'].includes(batch.state);
    const pendingBatch = batch && !['applied', 'discarded'].includes(batch.state);
    const inboxToggle = () => setFolded(old => ({ ...old, __ungrouped__: !inboxFolded }));
    return h('div', { className: 'dsh-smart-groups', 'data-smart-workspace': workspaceId }, error, makePanel(),
      !api?.subscribeAction && iconButton('工作区分组操作', event => setModal({ kind: 'workspace', anchor: event?.currentTarget }), state.busy),
      pendingBatch && h('div', { className: 'dsh-sg-progress' }, button(`${batch.state === 'applying' ? '正在应用分组建议' : runningBatch ? '正在生成分组建议' : '查看分组建议'}（${(batch.items || []).filter(item => !['queued', 'running'].includes(item.status)).length}/${batch.items?.length || 0}）`, () => setModal({ kind: 'progress' }), false, { 'aria-label': '查看分组建议进度' }), runningBatch && batch.state !== 'applying' && button('停止', () => safely(() => controller.execute('cancel')), state.busy, { 'aria-label': '停止生成建议' })),
      h('div', { role: 'group', 'aria-label': '工作区会话分组' }, tree.children.map(group => renderGroup(group, 1)),
        tree.sessions.length > 0 && h('div', { onDragOver: acceptDrop, onDrop: event => drop(event, null) },
          inboxHasSessions && (tree.children.length > 0 || inboxFolded) && h('div', { className: 'dsh-sg-folder' }, h('button', { type: 'button', className: 'dsh-sg-folder-toggle', 'aria-label': `${inboxFolded ? '展开' : '折叠'}分组：未分组`, 'aria-expanded': !inboxFolded, onClick: inboxToggle }, folderGlyph(!inboxFolded), h('span', { className: 'dsh-sg-name' }, '未分组')), lockSlot(false)), 
          !inboxFolded && members(tree, inboxHasSessions && tree.children.length > 0 ? 2 : 1), !tree.children.length && !inboxFolded && inboxHasSessions && button('折叠未分组', inboxToggle, false, { className: 'dsh-sg-button dsh-sg-more', 'aria-expanded': true }))));
  }
  function renderSmartWorkspaceSessions({ workspaceId, expanded, nodes, fallbackNodes, currentId, revealSessionId, orderBy }, renderSession) {
    if (workspaceId === undefined || !expanded) return fallbackNodes.map(node => renderSession(node));
    return h(SmartWorkspaceGroups, { key: workspaceId, workspaceId, nodes, fallbackNodes, currentId, revealSessionId, orderBy, renderSession });
  }
  return { SmartWorkspaceBrowser, SmartWorkspaceGroups, InlinePanel, Commands, InlineChoice, GroupSelect, NameForm, MoveGroupForm, ConfirmForm, Settings, SmartGroupsSettings, AutoGrouping, SelectionCheck, BatchPreview, BatchProgress, Activity, renderSmartWorkspaceSessions };
}

// Public slot-ledger adapter. The official workspace plugin remains mounted.
// Every rendered alias owns its own declarations; no private renderer faces are borrowed.
function nativeWorkspaceComponent(entry) {
  if (entry.locale !== 'workspace') return undefined;
  const component = entry.component;
  if (typeof component === 'function' && component.name === 'WorkspaceBrowser') return component;
  // Automation 1.0.27 may already have wrapped the official occurrence in place.
  // A new winner makes Automation restore the old entry and wrap ours through
  // its slot subscription. Never render the captured shell inside that alias.
  const original = component?.__dshNativeTabOriginal;
  if (component?.__dshNativeTabOwner === 'automation' && component.__dshAutomationWrapped === true
      && original === component.__dshAutomationOriginal && typeof original === 'function'
      && original.name === 'WorkspaceBrowser') return original;
}

function installSmartSidebarAddon(ctx, React, SmartWorkspaceBrowser, api) {
  const slot = 'sidebar.workspaces';
  const alias = key => 'koishi.smartGroups.' + key;
  let closed = false, signature = [], releases = [], watches = [], updating = false;
  const releaseMirrors = () => { for (const release of releases.splice(0).reverse()) release(); };
  const releaseWatches = () => { for (const release of watches.splice(0)) release(); };
  const capture = entry => {
    const keys = new Set(), identities = [entry]; let count = 0;
    const visit = (source, sourceSlot, depth) => {
      if (++count > 1000 || depth > 16) throw new Error('Sidebar extension tree exceeds the supported limit');
      const children = [];
      for (const key of Object.keys(source.children ?? {})) {
        if (keys.has(key)) throw new Error('Duplicate sidebar child ownership');
        keys.add(key);
        const entries = ctx.slots.entries(key); identities.push(entries);
        children.push({ key, entries: entries.map(child => visit(child, key, depth + 1)) });
      }
      return { source, sourceSlot, children };
    };
    return { tree: visit(entry, slot, 0), keys, identities };
  };
  const mount = (tree, NativeWorkspaceBrowser) => {
    const root = Boolean(NativeWorkspaceBrowser);
    const { source, sourceSlot, children } = tree;
    const declarations = Object.fromEntries(Object.entries(source.children ?? {}).map(([key, spec]) => [alias(key), spec]));
    const options = {
      ...source.options,
      name: root ? slot : alias(sourceSlot),
      ...(root ? { priority: -100 } : {}),
      ...(source.store ? { store: source.store } : {}),
      ...(source.locale ? { locale: source.locale } : {}),
      ...(source.select ? { select: source.select } : {}),
      ...(Object.keys(declarations).length ? { children: declarations } : {}),
      ...(root ? { inject: (...args) => ({
        ...(typeof source.inject === 'function' ? source.inject(...args) : source.inject ?? {}),
        smartGroupsApi: api, smartGroupsNativeActions: source.store ? args.at(-1) : undefined,
      }) } : source.inject ? { inject: source.inject } : {}),
    };
    const ChildComponent = source.component;
    function AuthorizedSidebarOccurrence(props) {
      const next = { ...props };
      let Component = ChildComponent;
      if (root) {
        const { smartGroupsNativeActions } = props;
        delete next.smartGroupsNativeActions;
        // Automation's Scheduled tree uses its own store; it is not a second
        // copy of the grouped Tasks tree (some of its workspace IDs are virtual).
        const scheduled = smartGroupsNativeActions != null && props.actions !== smartGroupsNativeActions;
        Component = scheduled ? NativeWorkspaceBrowser : SmartWorkspaceBrowser;
        if (scheduled) delete next.smartGroupsApi;
      }
      if (props.renderSlot) next.renderSlot = (key, ...args) => {
        if (!Object.hasOwn(source.children ?? {}, key)) throw new Error('Undeclared sidebar child: ' + key);
        return props.renderSlot(alias(key), ...args);
      };
      if (props.renderSlotChain) next.renderSlotChain = (key, ...args) => {
        if (!Object.hasOwn(source.children ?? {}, key)) throw new Error('Undeclared sidebar chain: ' + key);
        return props.renderSlotChain(alias(key), ...args);
      };
      return React.createElement(Component, next);
    }
    releases.push(ctx.slots.register(options, AuthorizedSidebarOccurrence));
    for (const { entries } of children) for (const child of entries) mount(child);
  };
  const sync = () => {
    if (closed || updating) return;
    updating = true;
    try {
      let native;
      const original = ctx.slots.entries(slot).find(entry => (native = nativeWorkspaceComponent(entry)) !== undefined);
      if (!original) { signature = []; releaseWatches(); releaseMirrors(); return; }
      const snapshot = capture(original);
      if (signature.length === snapshot.identities.length && signature.every((entry, i) => entry === snapshot.identities[i])) return;
      signature = snapshot.identities;
      releaseWatches(); releaseMirrors();
      watches = [...snapshot.keys].map(key => ctx.slots.subscribe(key, sync));
      mount(snapshot.tree, native);
    } catch (error) {
      releaseMirrors();
      console.warn('Smart groups: retaining the native sidebar because its extension tree cannot be safely mirrored.', error.message);
    } finally { updating = false; }
  };
  const stop = ctx.slots.subscribe(slot, sync);
  sync();
  return () => { if (closed) return; closed = true; stop(); releaseWatches(); releaseMirrors(); };
}

/** Register in the existing Settings navigation; do not create a separate settings shell. */
function installSmartGroupSettings(ctx, component, api) {
  return ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'koishi-smart-session-groups', order: 21,
    label: () => '会话分组', inject: () => ({ smartGroupsApi: api })
  }, component));
}

/** Fresh creation uses the same Host-backed Session service as the native workspace
 * button, but deliberately omits its optional reusable-blank id. Existing drafts
 * and manually grouped blank sessions must not be moved by another group's plus. */
function attachSmartGroupCreation(ctx, api) {
  const lifetime = new AbortController(), pending = new Set();
  const fail = (code, extra = {}) => { throw Object.assign(new Error(code), { code, ...extra }); };
  api.createInGroup = async (workspaceId, groupId) => {
    if (lifetime.signal.aborted) fail('closed');
    if (pending.has(workspaceId)) fail('session-create-pending');
    if (typeof ctx.sessions?.create !== 'function' || typeof ctx.uiWorkspace?.openSession !== 'function') fail('session-create-unavailable');
    pending.add(workspaceId);
    let sessionId, assigned = false, created = false;
    try {
      const before = await api('snapshot', { workspaceId }, lifetime.signal);
      if (!before.document.groups.some(group => group.id === groupId)) fail('group-not-found');
      lifetime.signal.throwIfAborted();
      sessionId = await ctx.sessions.create({ workspaceId });
      if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) fail('session-create-unavailable');
      created = true;
      lifetime.signal.throwIfAborted();
      const latest = await api('snapshot', { workspaceId }, lifetime.signal);
      if (!latest.document.groups.some(group => group.id === groupId)) fail('group-not-found');
      lifetime.signal.throwIfAborted();
      await api('mutate', { workspaceId, expectedRevision: latest.document.revision,
        operation: { type: 'assign', sessionIds: [sessionId], groupId } }, lifetime.signal);
      assigned = true;
      lifetime.signal.throwIfAborted();
      ctx.uiWorkspace.openSession(sessionId);
      return { sessionId };
    } catch (error) {
      if (created && !lifetime.signal.aborted) {
        // Creation is not rolled back or retried if assignment races another edit.
        // Keep the new conversation reachable through the native navigation.
        if (!assigned) try { ctx.uiWorkspace.openSession(sessionId); } catch { /* keep the original outcome */ }
        fail(assigned ? 'created-session-open-failed' : 'created-session-not-grouped', { createdSessionId: sessionId });
      }
      throw error;
    } finally { pending.delete(workspaceId); }
  };
  return () => { lifetime.abort(); pending.clear(); delete api.createInGroup; };
}

/** One entry in the existing native workspace menu opens the inline manager.
 * Group commands stay in that manager; no plugin popup provider is installed. */
function attachSmartGroupMenu(ctx, api) {
  const listeners = new Map(), pending = new Map();
  let closed = false;
  // Retain the mounted UI's lifecycle contract without storing unused menu state.
  api.setActionState = () => {};
  const emit = (workspaceId, action) => {
    for (const listener of listeners.get(workspaceId) ?? []) listener(action);
  };
  api.subscribeAction = (listener, workspaceId) => {
    if (closed) return () => {};
    const set = listeners.get(workspaceId) ?? new Set(); set.add(listener); listeners.set(workspaceId, set);
    const queued = pending.get(workspaceId); pending.delete(workspaceId);
    if (queued && Date.now() - queued.at < 10000) queueMicrotask(() => {
      if (!closed && set.has(listener)) listener(queued.action);
    });
    return () => { set.delete(listener); if (!set.size && listeners.get(workspaceId) === set) listeners.delete(workspaceId); };
  };
  const releaseWorkspace = ctx.contextMenus.register({
    id: 'workspace.koishi-smart-groups', target: 'workspace', order: 250,
    observe: () => [ctx.workspaces.list],
    resolve: ({ workspaceId }) => !closed && ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === workspaceId) ? [{
      id: 'groups', label: '会话分组',
      run: () => {
        if (closed) return;
        const action = { workspaceId, action: 'workspace', command: 'manage' };
        if (listeners.has(workspaceId)) return emit(workspaceId, action);
        // Expand the existing workspace; deliver only after its inline UI mounts.
        if (typeof ctx.uiWorkspace?.view?.setGroupExpanded !== 'function') return;
        pending.delete(workspaceId); pending.set(workspaceId, { at: Date.now(), action });
        while (pending.size > 16) pending.delete(pending.keys().next().value);
        ctx.uiWorkspace.view.setGroupExpanded(workspaceId, true);
      }
    }] : []
  });
  // Native individual-session menus and their providers remain untouched.
  return () => {
    if (closed) return;
    closed = true; releaseWorkspace(); listeners.clear(); pending.clear(); delete api.subscribeAction; delete api.setActionState;
  };
}

const { SmartWorkspaceBrowser, renderSmartWorkspaceSessions, SmartGroupsSettings } = createSmartGroupsComponents(react, WorkspaceBrowser, _deepseek_ai_dsh_client_ui_primitives);
function applySmartSidebar(ctx) {
  const api = createSmartGroupsApi(ctx.connection);
  ctx.effect(() => attachSmartGroupCreation(ctx, api), 'smart-groups: native session creation');
  ctx.effect(() => installSmartGroupSettings(ctx, SmartGroupsSettings, api), 'smart-groups: global settings page');
  ctx.effect(() => attachSmartGroupMenu(ctx, api), 'smart-groups: native menu');
  ctx.effect(() => installSmartSidebarAddon(ctx, react, SmartWorkspaceBrowser, api), 'smart-groups: sidebar aliases');
}
		// END smart-session-groups additions
		exports.apply = applySmartSidebar;
		exports.inject = ["connection", "slots", "uiWorkspace", "contextMenus", "workspaces", "sessions"];
		return module.exports;
	}
});

// Upstream source map omitted: deterministic derivative; see UPSTREAM.md.