# Kozmos LifeOS - Premium Light Design System

## 1. Core Philosophy & Aesthetic
This project involves a complete visual overhaul of the Kozmos LifeOS application. We are discarding the existing dark/gold dashboard in favor of an **ultra-premium, Apple-ecosystem-inspired Light Theme**. 
The new design must feel luxurious, breathable, minimalist, and highly professional. We are moving away from heavy generic UI towards a soft, floating, shadow-based interface similar to high-end concepts like "Melodia".

- **Primary Vibe:** Minimalist, Clean Desktop App, High-end SaaS, Apple Human Interface Guidelines.
- **Design Persona/Skills to Emulate:** `impeccable`, `ui-ux-pro-max`, `huashu-design`.

## 2. Color Palette (Strict Rules)
**CRITICAL INSTRUCTION:** NEVER use yellow, pink, purple, neon, or highly saturated generic colors. The palette must remain strictly sophisticated and mostly monochromatic.

- **Background (App Base):** Very soft Off-White (`#F8F9FA` or `#F3F4F6`) to provide a subtle base contrast.
- **Surfaces (Cards/Panels/Sidebar):** Pure White (`#FFFFFF`) to make content layers distinct.
- **Typography (Primary):** Deep Charcoal / Dark Slate (`#111827` or `#1F2937`) for high readability without the harshness of pure black.
- **Typography (Secondary):** Soft Gray (`#6B7280` or `#9CA3AF`) for subtitles, placeholders, and metadata.
- **Accent / Active States:** Stick to monochromatic contrast (e.g., Black/Charcoal pills for active tabs) or use a very muted, sophisticated slate/icy blue (`#F1F5F9`) for subtle hover states. No bright primary colors.
- **Borders/Dividers:** Avoid where possible. If necessary, use almost invisible ultra-light gray (`#F3F4F6`).

## 3. Layout & Structure (The "Floating" Concept)
- **Floating Sidebar Navigation:** Completely abandon the traditional full-height solid sidebar. Implement a "floating" sidebar on the left. It should be a standalone white panel with soft rounded corners (`rounded-[32px]`), detached from the screen edges. Active menu items should use a soft "pill" (rounded-full) background.
- **Dedicated Immersive Screens:** Sections like "Music Curator / Onboarding" or "DNA Analysis" should feel immersive. Give them their own dedicated, centered layouts utilizing large typography and clean grids, rather than cramping everything into standard dashboard containers.
- **Whitespace (Negative Space):** Double the standard padding and margins. Let the elements breathe. 
- **Cards:** Wrap grouped content in pure white cards with generous padding and thick rounded corners (`rounded-2xl` or `rounded-3xl`).

## 4. Depth & Subtle Effects
- **Restrained Glassmorphism:** Keep glassmorphism (frosted glass/backdrop-blur) extremely subtle and purposeful. Do not overdo it. Use it mainly for sticky headers, floating context menus, or the top navigation bar.
- **Shadows Over Borders:** Differentiate elements using very large, highly diffused, ultra-low-opacity drop shadows (e.g., `box-shadow: 0 10px 40px -10px rgba(0,0,0,0.04)`) rather than hard 1px borders. Elements should look like they are softly hovering over the off-white background.

## 5. Typography
- **Font Family:** Inter, SF Pro Display, or a similar sleek modern geometric sans-serif.
- **Hierarchy:** Create extreme contrast between heading weights and body text. 
- **Micro-copy:** Use tiny, elegant font sizes with wide letter-spacing (`tracking-widest`) for uppercase subheadings (e.g., "KİŞİSEL SEYİR PROFİLİ").

## 6. Execution Instructions for Stitch
1. Discard the old layout constraints from the uploaded screenshots. Do not just "invert" the colors of the dark mode.
2. Reimagine the UX flow. If a table looks boring, turn it into elegant grid cards. If a tab bar looks generic, turn it into an elegant iOS-style segmented control.
3. Apply this aesthetic universally across all uploaded screens: Finance Journal, Goals, Investments, Music Curator Onboarding, and Main Dashboard.
4. Ensure the UI feels like a $100/month premium productivity suite.
