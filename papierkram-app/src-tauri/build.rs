fn main() {
    // Das Programm-Symbol steckt in der .exe. Tauri merkt nicht von selbst,
    // wenn sich nur die Bilder ändern – ohne diese Zeile bliebe beim nächsten
    // Bauen das alte Symbol drin.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
