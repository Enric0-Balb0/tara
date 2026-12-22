// Il giorno della settimana di domani, da 0 (lunedì) a 6 (domenica), come nei testID delle righe
// di "Giorni della settimana" (settimana.yaml). Gira su questo PC: l'emulatore ha lo stesso fuso.
const today = new Date();
const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
output.domani = String((tomorrow.getDay() + 6) % 7);
