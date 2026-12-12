# 02 · Design System: Mirante

Identidade oficial da BRL (Branding Kit 2026), aplicada ao app Mirante. Substitui o antigo "Aurora Glass".
Código em `apps/web/src/design-system/` (barrel `@/design-system`); tokens em `apps/web/src/styles/tokens.css`.
Vitrine viva: `/dev/design-system` (todos os componentes, tema escuro e claro).

## 1. Princípios

1. **Vivo, não minimalista demais:** cartões, selos, meta com marcos, coruja presente.
2. **Sem cara de IA:** nada de degradê decorativo, brilho, halo, sombra colorida ou glow. Exceções: a coruja (imagem) e animações funcionais (energia, pulso, carregamento). Sem vidro nem blur.
3. **Valores modernos, menos cartonizados:** número grande solto no fundo, gráfico com a barra atual acesa, listas abertas com linhas finas.
4. **Fiel à marca:** logos, cores e produtos oficiais; nunca inventar.
5. Textos em português do Brasil, sem travessões na interface; "formação", nunca "imersão".

## 2. Tokens

Tema **escuro é o padrão** (`:root`, classe `.t-escuro`); o claro entra com `<html data-theme="light">` (classe `.t-claro`).
Troca de tema: `src/lib/theme.ts` (chave `credenciador.tema`) e `public/tema-inicial.js`.

### 2.1 Marca (iguais nos dois temas)

| Token Tailwind | Hex | Uso |
|---|---|---|
| `gold` | `#FFCD01` | Botão principal, barra de energia, medalha 1º, selo VIP |
| `orange` | `#EF8219` | Asterisco do carregamento, borda da coruja, "aguardando", medalha 3º |
| `green` | `#8BBF4A` | Pago, check-in ok, evento ativo |
| `shadow` / `ink-900` | `#1D1D1B` | Fundo escuro; texto sobre ouro |
| `vanguard` `agape` `match` `salus` | `#93000E` `#314898` `#183870` `#5EC3E6` | Cores de avatar e sub-marcas |
| `ink-*` | `#E4E4E4 #D6D6D6 #C9C9C9 #686868 #333333 #262626 #2B2B2B` | Cinzas oficiais |

### 2.2 Tema (protótipo, doc 06) e mapeamento para os tokens semânticos

| Protótipo | Escuro | Claro | Semântico usado pelos componentes |
|---|---|---|---|
| `--bg` | `#1D1D1B` | `#F2F1EC` | `--canvas` (`bg-canvas`) |
| `--sf` | `#262626` | `#FFFFFF` | `--surface`, `--surface-raised` |
| `--sf2` | `#333333` | `#E4E4E4` | `--surface-muted` |
| `--ln` | `#333333` | `#E4E4E4` | `--line` |
| `--tx` | `#FFFFFF` | `#1D1D1B` | `--fg` |
| `--mu` | `#C9C9C9` | `#686868` | `--fg-muted` (no claro `#5E5E5E`, para AA sobre `--sf2`) |
| `--ac` | `#FFCD01` | `#FFCD01` | `--brand`, `--cta` (botão principal) |
| `--act` | `#FFCD01` | `#1D1D1B` | `--brand-text` (ouro sobre creme não tem contraste) |
| `--acs` | ouro 14% | ouro 32% | `--brand-soft` |
| `--ok` / `--oks` | `#8BBF4A` / 18% | idem / 24% | `--success`, `--success-soft` |
| `--wa` / `--was` | `#EF8219` / 18% | idem / 20% | `--warning`, `--warning-soft` |

Sem equivalente no protótipo: `--danger` (escuro `#FF7B83`, claro Vanguard `#93000E`) e `--info` (Salus no escuro, Agape no claro).
Resultado da validação: sólidos da marca (válido verde, já utilizado ouro, inválido bordô, não verificado cinza) com texto `#1D1D1B` ou branco.
Texto sobre ouro é sempre `#1D1D1B`. Sombras: nenhuma, exceto camadas flutuantes (modal, folha, menus) em preto neutro.

### 2.3 Tipografia

**Sora** auto-hospedada (`@fontsource-variable/sora`, sem CDN; a CSP só permite `'self'`). Grift não está disponível e não é substituída.

| Uso | Classe | Tamanho / peso |
|---|---|---|
| Valor herói | `text-hero` (telão `text-tv`) | 44 px (140 px) / 800, -1 px |
| Título da tela | `text-h1` | 26 px / 700 |
| Nome em destaque | `text-h3` | 20 px / 700 |
| Corpo | `text-body` | 15 px |
| Sobrancelha | `text-overline uppercase` | 12 px, 2 px de espaçamento / 700, cor `--act` |
| Secundário | `text-caption` | 12 px, `text-fg-muted` |
| Barra inferior | `text-nav` | 10 px / 600 (700 no ativo) |

### 2.4 Forma e espaço

Margem lateral 20 a 24 px (`--page-gutter`). Raios: botão 16 (`rounded-md`), cartão 18 a 22 (`rounded-lg/xl`), selo pílula, ladrilho da coruja 20 a 28.
Toque mínimo 44 px; botão principal 52 a 56 px (`size="xl"` = 56).

### 2.5 Movimento

Animações funcionais: `animate-carga` (segmentos acesos pulsam em onda), `animate-ponta`, `animate-pulso` + `animate-onda` (carregamento), `animate-vivo` (ponto "agora"), `animate-avanca`. `prefers-reduced-motion` reduz tudo a fades curtos.

## 3. Componentes

Base: primitivos **Radix UI** + Tailwind + `class-variance-authority`. API pública inalterada em relação à versão anterior.

| Grupo | Componentes |
|---|---|
| Ações | `Button` (primary ouro · brand · secondary · **dashed** · ghost · danger · success), `IconButton`, `Fab` |
| Formulário | `Field`, `Input`, `PasswordInput`, `DocumentInput`, `OtpInput`, `Textarea`, `Select`, `Checkbox`, `Switch`, `SearchField`, `FileDropzone`, `SegmentedControl` (trilho com aba ouro) |
| Superfícies | `Card` (solid · glass [agora sólido] · highlight [ouro] · outline), `Sheet`, `Modal`, `ConfirmDialog`, `DropdownMenu`, `Tooltip`, `Popover`, `Tabs` (`variant="segmented"` ou `"underline"`) |
| Dados | `DataTable`, `Pagination`, `FilterBar`, `ListRow` (aberta, linha fina), `StatCard`, `Badge`, `StatusBadge`, `Avatar` (iniciais sobre cor de sub-marca), `KeyValue`, `ProgressRing`, `Stepper` |
| Feedback | `Toaster`, `Skeleton`, `Spinner`, `LoadingScreen` (usa `ExperienceLoader`), `EmptyState`, `ErrorState`, `InlineAlert` |
| Navegação | `AppShell`, `BottomNav`, `Sidebar`, `PageHeader`, `BackButton` |
| **Mirante** | `EnergyBar` + `segmentos()`, `MilestoneList`, `HeroValue`, `RankingRow`, `HourBars`, `OwlTile`, `MiranteBottomBar`, `TicketSeal`, `StatusPill`, `ExperienceLoader`, `LivePulse`, `BrandLogo`, `ProductLogo` |
| Ícones | `Icon*` e `MiranteIcon name=...` (19 ícones do doc 06: traço 1,8, 24 x 24, `currentColor`); `lucide-react` para o restante, sem emoji |

Detalhes do que é novo:

- **EnergyBar** (`paid`, `goal`, `milestones[{value,label,reached}]`, `size="phone"|"tv"`): 40 segmentos; cheios `floor(pago/meta*40)` em ouro com `carga` e atraso `i*0,06s`; o seguinte é a ponta (pisca); marcos são segmentos mais altos (34/22 px no celular, 90/60 no telão), cinza enquanto não atingidos. Rótulos dos marcos vêm dos dados.
- **RankingRow**: medalhas 1º ouro, 2º `#C9C9C9`, 3º laranja; demais só o número; `highlight` para a linha do usuário.
- **HourBars**: barras raio 6 em `--sf2`; a hora atual em ouro com `carga`.
- **MiranteBottomBar**: flutuante (16 px das bordas, 20 do fundo), altura 70, raio 24; coruja central 58 px com borda 2 px laranja subindo 30 px; itens configuráveis por perfil.
- **TicketSeal**: VIP ouro, Gold `--was`, Silver `--sf2`. **StatusPill**: ponto colorido (verde pago, laranja aguardando, ouro pago no caixa).
- **BrandLogo / ProductLogo**: duas imagens com `so-escuro` / `so-claro`; o CSS esconde a que não serve ao tema.

## 4. Assets

`apps/web/public/brand/`: `coruja_laranja.png` (sempre em ladrilho escuro, nos dois temas), `brl_*`, `experience_*`, `vanguard_*`, `iron_*` (`_escuro` e `_claro`), `asterisco_ouro.png`, `asterisco_experience.svg`.
Ícones do PWA e splash do iOS são gerados no build a partir de `public/logo.svg` (asterisco oficial em ouro sobre `#1D1D1B`). Nome do app: **Mirante**; tema e fundo do manifest `#1D1D1B`.

## 5. Regras de uso

- **Um `primary` por tela** (ouro, texto `#1D1D1B`, 56 px).
- Ações destrutivas usam `ConfirmDialog` com verbo explícito.
- Listas e tabelas têm os quatro estados: carregando, vazio, erro e conteúdo.
- Toast: sucesso 4 s, erro 7 s.
- Nada depende só de cor: estados levam ponto/ícone e texto.

## 6. Acessibilidade (WCAG 2.2 AA)

- Contraste dos pares de tokens verificado por `src/styles/contrast.test.ts` nos dois temas.
- Tudo operável por teclado; foco visível (ouro no escuro, `#1D1D1B` no claro); alvos de 44 px.
- `prefers-reduced-motion` e `prefers-contrast: more` respeitados.
- Idioma `pt-BR`.
