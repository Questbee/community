/** What the form itself says to the person answering, in the languages we can write well. */
import { EN, Messages } from "./form";

export interface Words extends Messages {
  send: string; sending: string; another: string; thanks: string; thanksBody: string; fix: string; remove: string; add: string;
  now: string; other: string; specify: string; locate: string; locating: string; onMap: string; typed: string; noGps: string;
  addPhoto: string; addFile: string; clear: string; phoneOnly: string; draft: string; agree: string; before: string; lat: string; lon: string;
  filesLeft: string; retry: string; closed: string; accuracy: string; language: string; offline: string;
}

const en: Words = {
  ...EN, send: "Send answers", sending: "Sending…", another: "Send another", thanks: "Thank you", thanksBody: "Your answers arrived.",
  fix: "Please check these before sending:", remove: "Remove", add: "Add another", now: "Now", other: "Other", specify: "Please say which",
  locate: "Use my position", locating: "Finding your position…", onMap: "Pick on a map", typed: "Type coordinates",
  noGps: "Your browser couldn't give a position here. Pick it on the map or type it.", addPhoto: "Add photo", addFile: "Add file", clear: "Clear",
  phoneOnly: "This question needs the Questbee phone app.", draft: "Your answers are kept on this device until you send them.",
  agree: "I have read this and I agree to take part", before: "Before you start", lat: "Latitude", lon: "Longitude",
  filesLeft: "Your answers arrived, but some files didn't.", retry: "Try the files again", closed: "This form isn't available",
  accuracy: "accurate to", language: "Language", offline: "Couldn't send. Your answers are safe on this device: check the connection and send again.",
};
const es: Words = {
  needed: "Falta esta respuesta", number: "Escriba un número, como 12.5", low: "El valor mínimo es", high: "El valor máximo es",
  email: "Ese correo no parece correcto", format: "No tiene el formato esperado", atLeast: "Agregue al menos",
  send: "Enviar respuestas", sending: "Enviando…", another: "Enviar otra", thanks: "Gracias", thanksBody: "Sus respuestas llegaron.",
  fix: "Revise esto antes de enviar:", remove: "Quitar", add: "Agregar otro", now: "Ahora", other: "Otro", specify: "Indique cuál",
  locate: "Usar mi posición", locating: "Buscando su posición…", onMap: "Marcar en el mapa", typed: "Escribir coordenadas",
  noGps: "El navegador no pudo dar la posición. Márquela en el mapa o escríbala.", addPhoto: "Agregar foto", addFile: "Agregar archivo", clear: "Borrar",
  phoneOnly: "Esta pregunta necesita la app de Questbee.", draft: "Sus respuestas se guardan en este dispositivo hasta enviarlas.",
  agree: "He leído esto y acepto participar", before: "Antes de empezar", lat: "Latitud", lon: "Longitud",
  filesLeft: "Sus respuestas llegaron, pero faltan archivos.", retry: "Reintentar los archivos", closed: "Este formulario no está disponible",
  accuracy: "precisión de", language: "Idioma", offline: "No se pudo enviar. Sus respuestas siguen en este dispositivo: revise la conexión y envíe de nuevo.",
};
const pt: Words = {
  needed: "Falta esta resposta", number: "Escreva um número, como 12.5", low: "O valor mínimo é", high: "O valor máximo é",
  email: "Este e-mail não parece correto", format: "Não está no formato esperado", atLeast: "Adicione pelo menos",
  send: "Enviar respostas", sending: "Enviando…", another: "Enviar outra", thanks: "Obrigado", thanksBody: "Suas respostas chegaram.",
  fix: "Confira isto antes de enviar:", remove: "Remover", add: "Adicionar outro", now: "Agora", other: "Outro", specify: "Diga qual",
  locate: "Usar minha posição", locating: "Buscando sua posição…", onMap: "Marcar no mapa", typed: "Digitar coordenadas",
  noGps: "O navegador não conseguiu a posição. Marque no mapa ou digite.", addPhoto: "Adicionar foto", addFile: "Adicionar arquivo", clear: "Limpar",
  phoneOnly: "Esta pergunta precisa do aplicativo Questbee.", draft: "Suas respostas ficam neste aparelho até o envio.",
  agree: "Li e aceito participar", before: "Antes de começar", lat: "Latitude", lon: "Longitude",
  filesLeft: "Suas respostas chegaram, mas faltam arquivos.", retry: "Tentar os arquivos de novo", closed: "Este formulário não está disponível",
  accuracy: "precisão de", language: "Idioma", offline: "Não foi possível enviar. Suas respostas continuam neste aparelho: confira a conexão e envie de novo.",
};
const fr: Words = {
  needed: "Cette réponse est nécessaire", number: "Écrivez un nombre, comme 12.5", low: "La valeur minimale est", high: "La valeur maximale est",
  email: "Cette adresse e-mail semble incorrecte", format: "Ce n'est pas le format attendu", atLeast: "Ajoutez au moins",
  send: "Envoyer les réponses", sending: "Envoi…", another: "Envoyer une autre réponse", thanks: "Merci", thanksBody: "Vos réponses sont arrivées.",
  fix: "Vérifiez ceci avant d'envoyer :", remove: "Retirer", add: "Ajouter", now: "Maintenant", other: "Autre", specify: "Précisez",
  locate: "Utiliser ma position", locating: "Recherche de votre position…", onMap: "Choisir sur la carte", typed: "Saisir les coordonnées",
  noGps: "Le navigateur n'a pas pu donner la position. Choisissez-la sur la carte ou saisissez-la.", addPhoto: "Ajouter une photo", addFile: "Ajouter un fichier", clear: "Effacer",
  phoneOnly: "Cette question nécessite l'application Questbee.", draft: "Vos réponses restent sur cet appareil jusqu'à l'envoi.",
  agree: "J'ai lu ceci et j'accepte de participer", before: "Avant de commencer", lat: "Latitude", lon: "Longitude",
  filesLeft: "Vos réponses sont arrivées, mais il manque des fichiers.", retry: "Réessayer les fichiers", closed: "Ce formulaire n'est pas disponible",
  accuracy: "précision de", language: "Langue", offline: "Envoi impossible. Vos réponses restent sur cet appareil : vérifiez la connexion et renvoyez.",
};
const ALL: Record<string, Words> = { en, es, pt, fr };

/** "Español (es)" → es; without a code, the browser's language. */
export function wordsFor(language: string | null | undefined): Words {
  const code = /\(([a-z]{2})/i.exec(language ?? "")?.[1]?.toLowerCase();
  if (code && ALL[code]) return ALL[code];
  const byName = Object.entries({ español: "es", spanish: "es", português: "pt", portuguese: "pt", français: "fr", french: "fr", english: "en" })
    .find(([n]) => (language ?? "").toLowerCase().startsWith(n))?.[1];
  if (byName) return ALL[byName];
  const nav = typeof navigator === "undefined" ? "en" : navigator.language.slice(0, 2).toLowerCase();
  return ALL[nav] ?? en;
}
