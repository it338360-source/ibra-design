
const $ = id => document.getElementById(id);

$("entrer").onclick = () => $("intro").hidden = true;
if (sessionStorage.vu) $("intro").hidden = true;
sessionStorage.vu = 1;

const db = supabase.createClient(
  window.CONFIG.url,
  window.CONFIG.cle
);

let user = null;
let admin = false;
let choix = null;
let aPayer = null;

const dire = t => {
  $("msg").textContent = t;
  scrollTo(0, 0);
};

function el(tag, texte, classe) {
  const e = document.createElement(tag);
  e.textContent = texte || "";
  if (classe) e.className = classe;
  return e;
}

function bouton(t, f) {
  const b = el("button", t);
  b.type = "button";
  b.onclick = f;
  return b;
}

const google = () => db.auth.signInWithOAuth({
  provider: "google",
  options: { redirectTo: location.origin }
});

async function demarrer() {
  user = (await db.auth.getSession()).data.session?.user || null;

  $("compte").textContent = user ? "Déconnexion" : "Continuer avec Google";

  $("compte").onclick = user
    ? async () => {
        await db.auth.signOut();
        location.reload();
      }
    : google;

  const { data, error } = await db
    .from("services")
    .select("*")
    .eq("actif", true)
    .order("prix");

  if (error) return dire("Services indisponibles : " + error.message);

  $("services").replaceChildren();

  data.forEach(s => {
    const c = el("div", "", "carte verre");
    c.append(
      el("b", s.nom),
      el("span", s.prix == null ? "Sur devis" : s.prix + " F CFA"),
      bouton("Commander", () => ouvrir(s))
    );
    $("services").append(c);
  });

  if (!user) return;

  admin = (await db.rpc("is_admin")).data === true;

  await profil();
  await commandes();
}

async function profil() {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error || !data) return;

  $("profil").hidden = false;
  $("qui").textContent = data.nom + " (" + data.email + ")";
  $("renommer").hidden = data.nom_modifie;

  $("renommer").onclick = async () => {
    const n = prompt("Nouveau nom (définitif)");
    if (!n) return;

    const { error } = await db.rpc("renommer", {
      nouveau: n
    });

    if (error) dire(error.message);
    else await profil();
  };
}

function ouvrir(s) {
  if (!user) return google();

  choix = s;

  $("commande").hidden = false;
  $("titre").textContent = s.nom;
  $("zoneAudio").hidden = !s.audio;

  $("commande").scrollIntoView();
}

$("commande").onsubmit = async e => {
  e.preventDefault();

  $("envoyer").disabled = true;

  try {
    const fichiers = [
      ...$("photos").files,
      ...(choix.audio ? $("audio").files : [])
    ];

    const chemins = [];

    for (const f of fichiers) {
      const chemin =
        user.id + "/" + crypto.randomUUID() + "." +
        f.name.split(".").pop();

      const { error } = await db.storage
        .from("commandes")
        .upload(chemin, f);

      if (error) throw error;

      chemins.push(chemin);
    }

    const champs = Object.fromEntries(new FormData(e.target));

    const { error } = await db.from("commandes").insert({
      ...champs,
      service_id: choix.id,
      prix: choix.prix,
      fichiers: chemins
    });

    if (error) throw error;

    e.target.reset();
    e.target.hidden = true;

    dire("Commande envoyée. La date sera confirmée par IBRA DESIGN.");

    await commandes();

  } catch (err) {
    dire("Envoi impossible : " + err.message);
  }

  $("envoyer").disabled = false;
};

async function commandes() {
  const { data, error } = await db
    .from("commandes")
    .select("*, services(nom), paiements(*)")
    .order("cree_le", { ascending: false });

  if (error) return dire(error.message);

  $("liste").hidden = false;
  $("commandes").replaceChildren();

  if (!data.length) {
    $("commandes").append(el("p", "Aucune commande pour le moment."));
  }

  for (const c of data) {
    const d = el("div", "", "carte verre");

    d.append(
      el("b", c.services?.nom || "Service"),
      el("span", c.statut),
      el("small", "Souhaitée le " + c.date_souhaitee),
      el("span", c.prix == null ? "Sur devis" : c.prix + " F CFA")
    );

    const paiements = c.paiements || [];

    const p = paiements.sort(
      (a, b) => b.cree_le.localeCompare(a.cree_le)
    )[0];

    if (p) {
      d.append(el("p", "Paiement : " + p.statut));
    }

    if (
      c.client_id === user.id &&
      c.statut !== "Refusée" &&
      (!p || p.statut === "Refusé")
    ) {
      d.append(bouton("Payer", () => {
        if (c.prix == null || Number(c.prix) <= 0) {
          dire("Le prix de cette commande doit d'abord être confirmé.");
          return;
        }

        aPayer = c;

        $("servicePaiement").textContent = c.services?.nom || "Service";
        $("montantPaiement").textContent = c.prix;

        $("paiement").reset();
        $("paiement").hidden = false;

        afficherNumero();
        $("paiement").scrollIntoView();
      }));
    }

    if (admin && p) {
      d.append(el("p", [
        p.nom_payeur,
        p.telephone,
        p.montant + " F CFA",
        p.moyen
      ].join(" | ")));

      const { data: r } = await db.storage
        .from("commandes")
        .createSignedUrl(p.recu, 3600);

      if (r) {
        const a = el("a", "Voir le reçu");
        a.href = r.signedUrl;
        a.target = "_blank";
        d.append(a);
      }

      if (p.statut === "En attente de vérification") {
        for (const [t, s] of [
          ["Accepter le paiement", "Accepté"],
          ["Refuser le paiement", "Refusé"]
        ]) {
          d.append(bouton(t, async () => {
            if (!confirm(t + " ? Vérifiez d'abord votre compte Orange Money / Wave.")) return;

            const { error } = await db
              .from("paiements")
              .update({ statut: s })
              .eq("id", p.id);

            if (error) dire(error.message);
            else await commandes();
          }));
        }
      }
    }

    if (admin) {
      d.append(el("p", [
        c.nom,
        c.telephone,
        c.description,
        c.infos,
        c.instructions
      ].filter(Boolean).join(" | ")));

      if (c.fichiers?.length) {
        const { data: liens } = await db.storage
          .from("commandes")
          .createSignedUrls(c.fichiers, 3600);

        (liens || []).forEach((l, i) => {
          if (!l.signedUrl) return;

          const a = el("a", "Fichier " + (i + 1));
          a.href = l.signedUrl;
          a.target = "_blank";
          d.append(a);
        });
      }

      for (const s of [
        "Acceptée",
        "Refusée",
        "Informations demandées"
      ]) {
        d.append(bouton(s, async () => {
          const { error } = await db
            .from("commandes")
            .update({ statut: s })
            .eq("id", c.id);

          if (error) dire(error.message);
          else await commandes();
        }));
      }
    }

    $("commandes").append(d);
  }
}

// Affichage du numéro de paiement
function afficherNumero() {
  const moyen = $("modePaiement").value;

  const numeros = {
    "Orange Money": window.CONFIG.orangeMoney,
    "Wave": window.CONFIG.wave
  };

  $("numeroPaiement").textContent = moyen
    ? "Numéro de paiement : " + (numeros[moyen] || "Numéro à configurer")
    : "Choisissez votre mode de paiement.";
}

$("modePaiement").onchange = afficherNumero;

// Envoi de la preuve de paiement
$("paiement").onsubmit = async e => {
  e.preventDefault();

  if (!aPayer) {
    dire("Commande introuvable.");
    return;
  }

  const b = $("confirmerPaiement");
  b.disabled = true;

  try {
    const f = $("recu").files[0];

    if (!f) throw new Error("Ajoutez votre capture de paiement.");

    const moyen = $("modePaiement").value;

    if (!moyen) throw new Error("Choisissez Orange Money ou Wave.");

    const montant = Number(aPayer.prix);

    if (!Number.isFinite(montant) || montant <= 0) {
      throw new Error("Montant de commande invalide.");
    }

    const recu =
      user.id + "/" + crypto.randomUUID() + "." +
      f.name.split(".").pop();

    const { error: uploadError } = await db.storage
      .from("commandes")
      .upload(recu, f);

    if (uploadError) throw uploadError;

    const { error } = await db.from("paiements").insert({
      commande_id: aPayer.id,
      nom_payeur: $("nomPayeur").value.trim(),
      telephone: $("telephonePayeur").value.trim(),
      montant: montant,
      moyen: moyen,
      recu: recu,
      statut: "En attente de vérification"
    });

    if (error) throw error;

    e.target.reset();
    e.target.hidden = true;
    aPayer = null;

    dire("Preuve envoyée ! Votre paiement est en attente de vérification.");

    await commandes();

  } catch (err) {
    dire("Envoi impossible : " + err.message);
  }

  b.disabled = false;
};

demarrer();
