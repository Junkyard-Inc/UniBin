
export const UI_TEXT = {
  common: {
    appName: 'UNIBIN',
    save: 'Salva',
    cancel: 'Annulla',
    close: 'Chiudi',
    apply: 'Applica filtri',
    reset: 'Azzera',
    confirm: 'Conferma',
    loading: 'Caricamento in corso...',
    retry: 'Riprova',
  },

  // Bottom navbar
  nav: {
    map: 'Mappa',
    trophies: 'Trofei',
    profile: 'Profilo',
    login: 'Accedi',
  },

  // Map and filters controls
  map: {
    quickFiltersAria: 'Filtri rapidi per tipologia di rifiuto',
    addBinTooltip: 'Segnala nuovo bidone',
    addBinAria: 'Segnala nuovo bidone',
    recenterActiveTooltip: 'Centratura attiva',
    recenterInactiveTooltip: 'Centra sulla tua posizione',
    searching: 'Caricamento in corso...',
    searchHere: 'Trova i bidoni in questa zona',
  },

  // Bin details
  bin: {
    directionsCta: 'Indicazioni stradali',
    favouriteAddAria: 'Salva nei preferiti',
    favouriteRemoveAria: 'Rimuovi dai preferiti',
    reportedByPrefix: 'Segnalato da',
    statusLabel: 'Stato attuale',
    statusConfirmCta: 'Conferma stato',
    statusUpdateCta: 'Aggiorna stato',
    statuses: {
      available: 'Disponibile',
      full: 'Pieno',
      damaged: 'Danneggiato',
    },
    reviewsTitle: 'Recensioni della community',
    reviewsEmpty: 'Nessuna recensione ancora. Sii il primo a lasciare un feedback!',
    addReviewCta: 'Scrivi una recensione',
    reviewTagsLabel: 'Parole chiave (es. Pulito, Pieno)',
    reviewTagsPlaceholder: 'Aggiungi tag e premi Invio...',
  },

  filterBin: {
    openFiltersTooltip: 'Tutti i filtri',
    openFiltersAria: 'Apri filtri avanzati',
    categLabel: 'Tipologia di rifiuti',
    radiusLabel: 'Raggio di ricerca',
    filtersDrawerTitle: 'Filtra i bidoni',
    filtersDrawerSubtitle: 'Puoi filtrare su una o più categorie di rifiuti da visualizzare sulla mappa e modificare il raggio di ricerca',
    error: 'Inserire un numero finito per il raggio.'
  },

  // New bin
  addBin: {
    drawerTitle: 'Segnala un nuovo bidone',
    drawerDescription: 'Seleziona le tipologie di bidoni che si trovano nella tua posizione ed inseriscine lo stato per ognuna di esse',
    typeLabel: 'Tipologia di rifiuto',
    categoryPlaceholder: 'Seleziona la categoria...',
    stateLabel: 'Stato',
    statePlaceholder: 'Seleziona lo stato...',
    states: {
    Empty: 'Vuoto',
    Full: 'Pieno',
    Broken: 'Danneggiato',
    Removed: 'Rimosso',
    Aflame: 'A fuoco',
  },
    submitCta: 'Pubblica bidone',
    submitSuccess: 'Caricamento completato'
  },

  // Dialog redirecting to login
  authPrompt: {
    title: 'Accesso richiesto',
    description:
      'Per salvare i bidoni nei preferiti, aggiungere nuove segnalazioni o lasciare recensioni devi accedere al tuo account UniBin.',
    loginCta: 'Vai al Login',
    cancelCta: 'Continua senza account',
  },
  
  ranks: {
    king: 'Re dei Monnezzari',
    pro: 'Monnezzaro',
    jr: 'Monnezzaro Jr',
    troll: 'Troll delle discariche',
    trash: 'Rifiuto della società',
  },

  achievements: {
    wipTitle: 'LAVORI IN CORSO!',
    wipDescription: "Questa pagina è ancora in fase di costruzione. \
    Presto potrete sbloccare una nuova sezione dedicata a fantastici premi!",
  },

  login: {
    emailPlaceholder: 'Inserisci email',
    emailLabel: 'Email',
    passwordPlaceholder: 'Inserisci password',
    passwordLabel: 'Password',
    title: 'Effettua l\'accesso',
    enterBtn: 'Accedi',
  },

  errors: {
    password: 'La password non corrisponde',
    email: 'Inserire un indirizzo email valido',
    required: 'Campo obbligatorio',
    positionUnavailable: 'Posizione non disponibile. Attiva la geolocalizzazione.',
    locationUnavailable: "C'è stato un errore durante l'acquisizione della posizione.",
    locationDenied: 'Non è stato attivato il permesso per accedere alla localizzazione.',
    locationTimeout: 'Il tempo di localizzazione è terminato prima di ricevere la posizione.',
    serverInsert: "Non è stato possibile l'inserimento del bidone",
    generic: 'Qualcosa è andato storto.',
  },
  
  details: {
    typeLabel: 'Tipo rifiuti',
    distance: 'Distanza',
    position: 'Coordinate',
    reportingUser: 'Segnalato da',
    reviewingUser: 'Ultimo aggiornamento di',
    lastUpdatedAt: 'Aggiornato il ',
    reliable: 'Affidabile',
    unreliable: 'Inaffidabile',
    partialAlert: 'I dati forniti non sono completi',
    reviewButton: 'Aggiorna lo stato',
  },
} as const;

 // Bin categories
export const BIN_TYPES = {
  paper: 'Carta',
  plastic: 'Plastica',
  batteries: 'Batterie',    
  clothes: 'Vestiti',
  glass: 'Vetro',
  organic: 'Organico',
  general: 'Indifferenziato',
  cigs: 'Mozziconi',
  oils: 'Olio esausto',
  greenwaste: 'Sfalci'
}