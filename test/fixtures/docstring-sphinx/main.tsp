import "@typespec/http";

using Http;

@service(#{ title: "Notes" })
@server("https://notes.example.com", "The notes service's origin.")
namespace Notes {
  model Note {
    id: string;
    text: string;
  }

  @error
  model NoteError {
    message: string;
  }

  /** A client of the notes service. */
  @python_name("AsyncNotesClient")
  interface NotesApi {
    /** Find notes. */
    @route("/notes")
    @get
    @returnsDoc("The notes that match.")
    @errorsDoc("When the query is malformed.")
    find_notes(
      /** Text the notes must contain. */
      @query text?: string,

      /**
       * At most this many notes.
       * The server caps it at 100.
       */
      @query limit?: int32,
    ): Note[] | NoteError;

    /** Read one note. */
    @route("/notes/{id}")
    @get
    get_note(@path id: string): Note | NoteError;
  }
}

/** A namespace that is not a service, so its interface is a protocol. */
namespace Store {
  interface NoteStore {
    /** Store a note. */
    @returnsDoc("The stored note.")
    @errorsDoc("When the store is full.")
    put(note: Notes.Note): Notes.Note;
  }
}
