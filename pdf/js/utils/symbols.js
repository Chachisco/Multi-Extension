export const SYMBOL_CATEGORIES = [
    { id: 'formatting', i18nKey: 'cat_formatting', label: 'Formatação & Texto' },
    { id: 'greek',      i18nKey: 'cat_greek',      label: 'Letras Gregas' },
    { id: 'operators',  i18nKey: 'cat_operators',  label: 'Operadores & Cálculo' },
    { id: 'relations',  i18nKey: 'cat_relations',  label: 'Relações' },
    { id: 'logic',      i18nKey: 'cat_logic',      label: 'Lógica & Conjuntos' },
    { id: 'arrows',     i18nKey: 'cat_arrows',     label: 'Setas' },
    { id: 'sets',       i18nKey: 'cat_sets',       label: 'Conjuntos Numéricos & Geometria' }
];

export const TEXT_FORMATS = [
    {
        id: 'fmt_bold',
        name: 'Negrito',
        labelHtml: '<strong>B</strong>',
        cmd: '** **',
        prefix: '**',
        suffix: '**',
        cat: 'formatting',
        tags: ['bold', 'strong', 'negrito', 'markdown']
    },
    {
        id: 'fmt_italic',
        name: 'Itálico',
        labelHtml: '<em>I</em>',
        cmd: '* *',
        prefix: '*',
        suffix: '*',
        cat: 'formatting',
        tags: ['italic', 'italico', 'cursivo', 'markdown']
    },
    {
        id: 'fmt_underline',
        name: 'Sublinhado',
        labelHtml: '<u>U</u>',
        cmd: '__ __',
        prefix: '__',
        suffix: '__',
        cat: 'formatting',
        tags: ['underline', 'sublinhado', 'markdown']
    },
    {
        id: 'fmt_highlight',
        name: 'Realce',
        labelHtml: '<mark class="latex-fmt-mark">H</mark>',
        cmd: '== ==',
        prefix: '==',
        suffix: '==',
        cat: 'formatting',
        tags: ['highlight', 'destaque', 'realce', 'marcador', 'mark']
    },
    {
        id: 'fmt_code',
        name: 'Código inline',
        labelHtml: '<code class="latex-fmt-code">&lt;/&gt;</code>',
        cmd: '` `',
        prefix: '`',
        suffix: '`',
        cat: 'formatting',
        tags: ['code', 'codigo', 'inline', 'mono']
    },
    {
        id: 'fmt_sub',
        name: 'Subscrito',
        labelHtml: 'x<sub>n</sub>',
        cmd: '_{ }',
        prefix: '_{',
        suffix: '}',
        cat: 'formatting',
        tags: ['sub', 'subscrito', 'subscript', 'indice']
    },
    {
        id: 'fmt_sup',
        name: 'Sobrescrito',
        labelHtml: 'x<sup>n</sup>',
        cmd: '^{ }',
        prefix: '^{',
        suffix: '}',
        cat: 'formatting',
        tags: ['sup', 'sobrescrito', 'superscript', 'expoente', 'potencia']
    },
    {
        id: 'fmt_todo',
        name: 'Checklist (por fazer)',
        labelHtml: '☐',
        cmd: '[ ]',
        prefix: '[ ] ',
        suffix: '',
        cat: 'formatting',
        tags: ['checkbox', 'checklist', 'todo', 'tarefa', 'lista']
    },
    {
        id: 'fmt_done',
        name: 'Checklist (feito)',
        labelHtml: '☑',
        cmd: '[x]',
        prefix: '[x] ',
        suffix: '',
        cat: 'formatting',
        tags: ['checkbox', 'checklist', 'done', 'feito', 'concluido']
    }
];

export const LATEX_SYMBOLS = [
    // Letras Gregas
    {
        id: 'alpha',
        name: 'Alfa',              // fallback for translation
        cmd: '\\alpha',            // Main command
        cmd_alt: ['\\alfa'],       // Alternative command
        char: 'α',
        cat: 'greek',
        tags: ['grega']            // optional for search
    },
    { id: 'alpha_cap',   name: 'Alfa (Maiúscula)',   cmd: '\\Alpha',   cmd_alt: ['\\Alfa'],   char: 'Α', cat: 'greek' },
    { id: 'beta',        name: 'Beta',               cmd: '\\beta',                           char: 'β', cat: 'greek' },
    { id: 'beta_cap',    name: 'Beta (Maiúscula)',   cmd: '\\Beta',                           char: 'Β', cat: 'greek' },
    { id: 'gamma',       name: 'Gama',               cmd: '\\gamma',   cmd_alt: ['\\gama'],   char: 'γ', cat: 'greek' },
    { id: 'gamma_cap',   name: 'Gama (Maiúscula)',   cmd: '\\Gamma',   cmd_alt: ['\\Gama'],   char: 'Γ', cat: 'greek' },
    { id: 'delta',       name: 'Delta',              cmd: '\\delta',                          char: 'δ', cat: 'greek' },
    { id: 'delta_cap',   name: 'Delta (Maiúscula)',  cmd: '\\Delta',                          char: 'Δ', cat: 'greek' },
    { id: 'epsilon',     name: 'Épsilon',            cmd: '\\epsilon',                        char: 'ε', cat: 'greek' },
    { id: 'epsilon_cap', name: 'Épsilon (Maiúscula)',cmd: '\\Epsilon',                        char: 'Ε', cat: 'greek' },
    { id: 'zeta',        name: 'Zeta',               cmd: '\\zeta',                           char: 'ζ', cat: 'greek' },
    { id: 'zeta_cap',    name: 'Zeta (Maiúscula)',   cmd: '\\Zeta',                           char: 'Ζ', cat: 'greek' },
    { id: 'eta',         name: 'Eta',                cmd: '\\eta',                            char: 'η', cat: 'greek' },
    { id: 'eta_cap',     name: 'Eta (Maiúscula)',    cmd: '\\Eta',                            char: 'Η', cat: 'greek' },
    { id: 'theta',       name: 'Teta',               cmd: '\\theta',   cmd_alt: ['\\teta'],   char: 'θ', cat: 'greek' },
    { id: 'theta_cap',   name: 'Teta (Maiúscula)',   cmd: '\\Theta',   cmd_alt: ['\\Teta'],   char: 'Θ', cat: 'greek' },
    { id: 'iota',        name: 'Iota',               cmd: '\\iota',                           char: 'ι', cat: 'greek' },
    { id: 'iota_cap',    name: 'Iota (Maiúscula)',   cmd: '\\Iota',                           char: 'Ι', cat: 'greek' },
    { id: 'kappa',       name: 'Capa',               cmd: '\\kappa',                          char: 'κ', cat: 'greek' },
    { id: 'kappa_cap',   name: 'Capa (Maiúscula)',   cmd: '\\Kappa',                          char: 'Κ', cat: 'greek' },
    { id: 'lambda',      name: 'Lambda',             cmd: '\\lambda',                         char: 'λ', cat: 'greek' },
    { id: 'lambda_cap',  name: 'Lambda (Maiúscula)', cmd: '\\Lambda',                         char: 'Λ', cat: 'greek' },
    { id: 'mu',          name: 'Mi',                 cmd: '\\mu',                             char: 'μ', cat: 'greek', tags: ['micro'] },
    { id: 'mu_cap',      name: 'Mi (Maiúscula)',     cmd: '\\Mu',                             char: 'Μ', cat: 'greek' },
    { id: 'nu',          name: 'Ni',                 cmd: '\\nu',                             char: 'ν', cat: 'greek' },
    { id: 'nu_cap',      name: 'Ni (Maiúscula)',     cmd: '\\Nu',                             char: 'Ν', cat: 'greek' },
    { id: 'xi',          name: 'Xi',                 cmd: '\\xi',                             char: 'ξ', cat: 'greek' },
    { id: 'xi_cap',      name: 'Xi (Maiúscula)',     cmd: '\\Xi',                             char: 'Ξ', cat: 'greek' },
    { id: 'omicron',     name: 'Ómicron',            cmd: '\\omicron',                        char: 'ο', cat: 'greek' },
    { id: 'omicron_cap', name: 'Ómicron (Maiúscula)',cmd: '\\Omicron',                        char: 'Ο', cat: 'greek' },
    { id: 'pi',          name: 'Pi',                 cmd: '\\pi',                             char: 'π', cat: 'greek' },
    { id: 'pi_cap',      name: 'Pi (Maiúscula)',     cmd: '\\Pi',                             char: 'Π', cat: 'greek' },
    { id: 'rho',         name: 'Rô',                 cmd: '\\rho',                            char: 'ρ', cat: 'greek' },
    { id: 'rho_cap',     name: 'Rô (Maiúscula)',     cmd: '\\Rho',                            char: 'Ρ', cat: 'greek' },
    { id: 'sigma',       name: 'Sigma',              cmd: '\\sigma',                          char: 'σ', cat: 'greek' },
    { id: 'sigma_cap',   name: 'Sigma (Maiúscula)',  cmd: '\\Sigma',                          char: 'Σ', cat: 'greek' },
    { id: 'tau',         name: 'Tau',                cmd: '\\tau',                            char: 'τ', cat: 'greek' },
    { id: 'tau_cap',     name: 'Tau (Maiúscula)',    cmd: '\\Tau',                            char: 'Τ', cat: 'greek' },
    { id: 'upsilon',     name: 'Ípsilon',            cmd: '\\upsilon',                        char: 'υ', cat: 'greek' },
    { id: 'upsilon_cap', name: 'Ípsilon (Maiúscula)',cmd: '\\Upsilon',                        char: 'Υ', cat: 'greek' },
    { id: 'phi',         name: 'Fi',                 cmd: '\\phi',     cmd_alt: ['\\fi'],     char: 'φ', cat: 'greek' },
    { id: 'phi_cap',     name: 'Fi (Maiúscula)',     cmd: '\\Phi',     cmd_alt: ['\\Fi'],     char: 'Φ', cat: 'greek' },
    { id: 'chi',         name: 'Qui',                cmd: '\\chi',                            char: 'χ', cat: 'greek' },
    { id: 'chi_cap',     name: 'Qui (Maiúscula)',    cmd: '\\Chi',                            char: 'Χ', cat: 'greek' },
    { id: 'psi',         name: 'Psi',                cmd: '\\psi',                            char: 'ψ', cat: 'greek' },
    { id: 'psi_cap',     name: 'Psi (Maiúscula)',    cmd: '\\Psi',                            char: 'Ψ', cat: 'greek' },
    { id: 'omega',       name: 'Ómega',              cmd: '\\omega',                          char: 'ω', cat: 'greek' },
    { id: 'omega_cap',   name: 'Ómega (Maiúscula)',  cmd: '\\Omega',                          char: 'Ω', cat: 'greek', tags: ['ohm'] },

    // Operadores & Cálculo
    { id: 'inf',    name: 'Infinito',           cmd: '\\inf',    cmd_alt: ['\\infty'],   char: '∞', cat: 'operators' },
    { id: 'int',    name: 'Integral',           cmd: '\\int',                            char: '∫', cat: 'operators' },
    { id: 'iint',   name: 'Integral duplo',     cmd: '\\iint',                           char: '∬', cat: 'operators' },
    { id: 'oint',   name: 'Integral de linha',  cmd: '\\oint',                           char: '∮', cat: 'operators', tags: ['fechado', 'contorno'] },
    { id: 'sum',    name: 'Somatório',          cmd: '\\sum',                            char: '∑', cat: 'operators', tags: ['soma'] },
    { id: 'prod',   name: 'Produtório',         cmd: '\\prod',                           char: '∏', cat: 'operators', tags: ['produto'] },
    { id: 'nabla',  name: 'Nabla / Gradiente',  cmd: '\\nabla',                          char: '∇', cat: 'operators', tags: ['divergente', 'rotacional'] },
    { id: 'part',   name: 'Derivada parcial',   cmd: '\\part',   cmd_alt: ['\\partial'], char: '∂', cat: 'operators' },
    { id: 'sqrt',   name: 'Raiz quadrada',      cmd: '\\sqrt',                           char: '√', cat: 'operators' },
    { id: 'pm',     name: 'Mais ou menos',      cmd: '\\pm',                             char: '±', cat: 'operators' },
    { id: 'mp',     name: 'Menos ou mais',      cmd: '\\mp',                             char: '∓', cat: 'operators' },
    { id: 'times',  name: 'Multiplicação',      cmd: '\\times',                          char: '×', cat: 'operators', tags: ['vezes'] },
    { id: 'div',    name: 'Divisão',            cmd: '\\div',                            char: '÷', cat: 'operators' },
    { id: 'cdot',   name: 'Ponto multiplicador',cmd: '\\cdot',                           char: '⋅', cat: 'operators' },

    // Relações
    { id: 'propto', name: 'Proporcional a',     cmd: '\\propto', char: '∝', cat: 'relations' },
    { id: 'neq',    name: 'Diferente de',       cmd: '\\neq',    char: '≠', cat: 'relations' },
    { id: 'leq',    name: 'Menor ou igual',     cmd: '\\leq',    char: '≤', cat: 'relations' },
    { id: 'geq',    name: 'Maior ou igual',     cmd: '\\geq',    char: '≥', cat: 'relations' },
    { id: 'approx', name: 'Aproximadamente',    cmd: '\\approx', char: '≈', cat: 'relations' },
    { id: 'equiv',  name: 'Equivalente a',      cmd: '\\equiv',  char: '≡', cat: 'relations', tags: ['identico'] },
    { id: 'sim',    name: 'Semelhante a',       cmd: '\\sim',    char: '∼', cat: 'relations', tags: ['til'] },
    { id: 'cong',   name: 'Congruente a',       cmd: '\\cong',   char: '≅', cat: 'relations' },

    // Lógica & Conjuntos
    { id: 'forall',    name: 'Para todo',           cmd: '\\forall',    char: '∀', cat: 'logic' },
    { id: 'exists',    name: 'Existe',              cmd: '\\exists',    char: '∃', cat: 'logic' },
    { id: 'nexists',   name: 'Não existe',          cmd: '\\nexists',   char: '∄', cat: 'logic' },
    { id: 'in',        name: 'Pertence a',          cmd: '\\in',        char: '∈', cat: 'logic' },
    { id: 'notin',     name: 'Não pertence a',      cmd: '\\notin',     char: '∉', cat: 'logic' },
    { id: 'subset',    name: 'Subconjunto de',      cmd: '\\subset',    char: '⊂', cat: 'logic', tags: ['contido'] },
    { id: 'subseteq',  name: 'Subconjunto ou igual',cmd: '\\subseteq',  char: '⊆', cat: 'logic' },
    { id: 'union',     name: 'União',               cmd: '\\union',     char: '∪', cat: 'logic' },
    { id: 'intersect', name: 'Interseção',          cmd: '\\intersect', char: '∩', cat: 'logic' },
    { id: 'emptyset',  name: 'Conjunto vazio',      cmd: '\\emptyset',  char: '∅', cat: 'logic' },
    { id: 'and',       name: 'E lógico',            cmd: '\\and',       char: '∧', cat: 'logic', tags: ['conjuncao'] },
    { id: 'or',        name: 'Ou lógico',           cmd: '\\or',        char: '∨', cat: 'logic', tags: ['disjuncao'] },
    { id: 'not',       name: 'Negação lógica',      cmd: '\\not',       char: '¬', cat: 'logic' },
    { id: 'therefore', name: 'Portanto',            cmd: '\\therefore', char: '∴', cat: 'logic' },
    { id: 'because',   name: 'Porque',              cmd: '\\because',   char: '∵', cat: 'logic' },

    // Setas
    { id: 'rightarrow',           name: 'Seta para a direita',      cmd: '\\rightarrow',     cmd_alt: ['\\->'],  char: '→', cat: 'arrows' },
    { id: 'leftarrow',            name: 'Seta para a esquerda',     cmd: '\\leftarrow',      cmd_alt: ['\\<-'],  char: '←', cat: 'arrows' },
    { id: 'leftrightarrow',       name: 'Seta dupla',               cmd: '\\leftrightarrow', cmd_alt: ['\\<->'], char: '↔', cat: 'arrows' },
    { id: 'rightarrow_double',    name: 'Implica',                  cmd: '\\Rightarrow',     cmd_alt: ['\\=>'],  char: '⇒', cat: 'arrows' },
    { id: 'leftrightarrow_double',name: 'Se e só se',               cmd: '\\Leftrightarrow', cmd_alt: ['\\<=>'], char: '⇔', cat: 'arrows', tags: ['equivalencia'] },
    { id: 'uparrow',              name: 'Seta para cima',           cmd: '\\uparrow',                            char: '↑', cat: 'arrows' },
    { id: 'downarrow',            name: 'Seta para baixo',          cmd: '\\downarrow',                          char: '↓', cat: 'arrows' },

    // Conjuntos Numéricos & Geometria
    { id: 'set_r',    name: 'Números Reais',     cmd: '\\R',        char: 'ℝ', cat: 'sets', tags: ['reais'] },
    { id: 'set_n',    name: 'Números Naturais',  cmd: '\\N',        char: 'ℕ', cat: 'sets', tags: ['naturais'] },
    { id: 'set_z',    name: 'Números Inteiros',  cmd: '\\Z',        char: 'ℤ', cat: 'sets', tags: ['inteiros'] },
    { id: 'set_q',    name: 'Números Racionais', cmd: '\\Q',        char: 'ℚ', cat: 'sets', tags: ['racionais'] },
    { id: 'set_c',    name: 'Números Complexos', cmd: '\\C',        char: 'ℂ', cat: 'sets', tags: ['complexos'] },
    { id: 'degree',   name: 'Grau',              cmd: '\\degree',   char: '°', cat: 'sets' },
    { id: 'angle',    name: 'Ângulo',            cmd: '\\angle',    char: '∠', cat: 'sets' },
    { id: 'perp',     name: 'Perpendicular',     cmd: '\\perp',     char: '⊥', cat: 'sets' },
    { id: 'parallel', name: 'Paralelo',          cmd: '\\parallel', char: '∥', cat: 'sets' },
    { id: 'aleph',    name: 'Álef',              cmd: '\\aleph',    char: 'ℵ', cat: 'sets' }
];
