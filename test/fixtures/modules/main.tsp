namespace Pets {
  namespace Dogs {
    model Dog {
      name: string;
    }
  }

  namespace Cats {
    model Cat {
      dog: Pets.Dogs.Dog;
    }
  }

  namespace Internal {
    internal model Secret {
      code: string;
    }
  }
}
